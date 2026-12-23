import { Activities, Scope, type Stop } from './scope.ts';

export interface User {
  id: string;
  name: string;
}

export type Ending = 'hungUp' | 'declined' | 'noAnswer' | 'missed' | 'failed' | 'lost';

export type CallEvent =
  | { type: 'dial'; peer: User }
  | { type: 'invited'; callId: string; peer: User }
  | { type: 'bandwidth'; kbps: number }
  | { type: 'accept' | 'decline' | 'hangUp' | 'dismiss' }
  | { type: 'toggleMic' | 'toggleCamera' | 'shareScreen' | 'stopSharing' }
  | { type: 'cancelled' | 'answered' | 'declined' | 'answeredElsewhere' | 'peerLeft' | 'linkLost' }
  | { type: 'interrupted' | 'resumed' };

/** What the app does for a call. */
export interface Phone {
  cancelInvite(callId: string): void;
  reject(callId: string): void;
  leave(callId: string): void;
  logCall(peer: User, reason: Ending): void;

  ringback(): Stop;
  ringtone(peer: User): Stop;
  keepAwake(): Stop;
  showOnHold(callId: string): Stop;
  sendMic(): Stop;
  sendCamera(): Stop;
  sendScreen(): Stop;

  /** Asks the server to ring the other person; gives the call's ID. */
  invite(peer: User, signal: AbortSignal): Promise<string>;
  openDevices(signal: AbortSignal): Promise<void>;
  joinRoom(callId: string, signal: AbortSignal): Promise<void>;
  rejoinRoom(callId: string, signal: AbortSignal): Promise<void>;
}

export type CallState =
  | { at: 'idle' }
  | { at: 'inviting'; peer: User }
  | { at: 'ringing' | 'incoming'; callId: string; peer: User }
  | { at: 'joining'; callId: string; peer: User; devicesOpen: boolean; roomEntered: boolean }
  | LiveState
  | { at: 'ended'; peer: User; reason: Ending };

export interface LiveState {
  at: 'live';
  callId: string;
  peer: User;
  reconnecting: boolean;
  onHold: boolean;
  micOpen: boolean;
  sharing: boolean;
  /** Kept while the screen is shared or the call is on hold. */
  camera: 'sending' | 'paused' | 'off';
}

function activitiesOf(state: CallState, phone: Phone): Record<string, () => Stop> {
  switch (state.at) {
    case 'ringing':
      return { ringback: () => phone.ringback() };
    case 'incoming':
      return { ringtone: () => phone.ringtone(state.peer) };
    case 'joining':
      return { keepAwake: () => phone.keepAwake() };
    case 'live':
      return {
        keepAwake: () => phone.keepAwake(),
        ...(state.onHold
          ? { showOnHold: () => phone.showOnHold(state.callId) }
          : {
              ...(state.micOpen && { sendMic: () => phone.sendMic() }),
              ...(state.sharing && { sendScreen: () => phone.sendScreen() }),
              ...(!state.sharing && state.camera === 'sending' && { sendCamera: () => phone.sendCamera() }),
            }),
      };
    default:
      return {};
  }
}

/** One person's side of a one-to-one video call, from ringing to hanging up. */
export function createCall(phone: Phone) {
  let state: CallState = { at: 'idle' };
  const activities = new Activities();
  const stage = new Scope();
  const link = new Scope();
  const hold = new Scope();

  function set(next: CallState): void {
    state = next;
    activities.sync(activitiesOf(state, phone));
  }

  function enter(next: CallState): void {
    stage.end();
    link.end();
    hold.end();
    set(next);
  }

  function enterInviting(peer: User): void {
    enter({ at: 'inviting', peer });
    stage.run(
      (signal) => phone.invite(peer, signal),
      (callId) => enterRinging(callId, peer),
      () => enterEnded(peer, 'failed'),
    );
  }

  function enterRinging(callId: string, peer: User): void {
    enter({ at: 'ringing', callId, peer });
    stage.after(45_000, () => {
      phone.cancelInvite(callId);
      enterEnded(peer, 'noAnswer');
    });
  }

  function enterIncoming(callId: string, peer: User): void {
    enter({ at: 'incoming', callId, peer });
    stage.after(45_000, () => enterEnded(peer, 'missed'));
  }

  function enterJoining(callId: string, peer: User): void {
    enter({ at: 'joining', callId, peer, devicesOpen: false, roomEntered: false });
    const fail = () => enterEnded(peer, 'failed');
    const finish = (part: 'devicesOpen' | 'roomEntered') => () => {
      if (state.at !== 'joining') return;
      set({ ...state, [part]: true });
      if (state.devicesOpen && state.roomEntered) enterLive(callId, peer);
    };
    stage.run((signal) => phone.openDevices(signal), finish('devicesOpen'), fail);
    stage.run((signal) => phone.joinRoom(callId, signal), finish('roomEntered'), fail, {
      times: 3,
      waitMs: 1_000,
      maxWaitMs: 1_000,
    });
    stage.after(20_000, fail);
  }

  function enterLive(callId: string, peer: User): void {
    enter({
      at: 'live',
      callId,
      peer,
      reconnecting: false,
      onHold: false,
      micOpen: true,
      sharing: false,
      camera: 'sending',
    });
  }

  function enterEnded(peer: User, reason: Ending): void {
    const before = state;
    enter({ at: 'ended', peer, reason });
    if (before.at === 'joining' || before.at === 'live') phone.leave(before.callId);
    phone.logCall(peer, reason);
    stage.after(5_000, () => enter({ at: 'idle' }));
  }

  function updateLive(change: Partial<LiveState>): void {
    if (state.at === 'live') set({ ...state, ...change });
  }

  function reconnect({ callId, peer }: LiveState): void {
    updateLive({ reconnecting: true });
    const lost = () => enterEnded(peer, 'lost');
    link.run(
      (signal) => phone.rejoinRoom(callId, signal),
      () => {
        link.end();
        updateLive({ reconnecting: false });
      },
      lost,
      { times: 5, waitMs: 1_000, maxWaitMs: 8_000 },
    );
    link.after(30_000, lost);
  }

  function sendLive(live: LiveState, event: CallEvent): void {
    if (event.type === 'linkLost') {
      if (!live.reconnecting) reconnect(live);
      return;
    }
    if (live.onHold) {
      if (event.type === 'resumed') {
        hold.end();
        updateLive({ onHold: false });
      }
      return;
    }
    switch (event.type) {
      case 'interrupted':
        updateLive({ onHold: true });
        hold.after(600_000, () => enterEnded(live.peer, 'lost'));
        return;
      case 'toggleMic':
        return updateLive({ micOpen: !live.micOpen });
      case 'shareScreen':
        return updateLive({ sharing: true });
      case 'stopSharing':
        return updateLive({ sharing: false });
      case 'toggleCamera':
        if (!live.sharing) updateLive({ camera: live.camera === 'off' ? 'sending' : 'off' });
        return;
      case 'bandwidth':
        if (live.sharing) return;
        if (live.camera === 'sending' && event.kbps < 150) updateLive({ camera: 'paused' });
        if (live.camera === 'paused' && event.kbps > 400) updateLive({ camera: 'sending' });
    }
  }

  function send(event: CallEvent): void {
    if (state.at === 'idle' || state.at === 'ended') {
      if (event.type === 'dial') enterInviting(event.peer);
      if (event.type === 'invited') enterIncoming(event.callId, event.peer);
      if (event.type === 'dismiss' && state.at === 'ended') enter({ at: 'idle' });
      return;
    }
    // Busy: a second call is turned away.
    if (event.type === 'invited') return phone.reject(event.callId);

    const { peer } = state;
    switch (state.at) {
      case 'inviting':
        if (event.type === 'hangUp') enterEnded(peer, 'hungUp');
        return;
      case 'ringing':
        switch (event.type) {
          case 'answered':
            return enterJoining(state.callId, peer);
          case 'declined':
            return enterEnded(peer, 'declined');
          case 'hangUp':
            phone.cancelInvite(state.callId);
            return enterEnded(peer, 'hungUp');
        }
        return;
      case 'incoming':
        switch (event.type) {
          case 'accept':
            return enterJoining(state.callId, peer);
          case 'decline':
            phone.reject(state.callId);
            return enterEnded(peer, 'declined');
          case 'answeredElsewhere':
            return enter({ at: 'idle' });
          case 'cancelled':
            return enterEnded(peer, 'missed');
        }
        return;
      case 'joining':
      case 'live':
        if (event.type === 'hangUp' || event.type === 'peerLeft') enterEnded(peer, 'hungUp');
        else if (state.at === 'live') sendLive(state, event);
    }
  }

  return {
    get state() {
      return state;
    },
    send,
  };
}
