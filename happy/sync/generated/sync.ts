// Generated from sync.delight. Do not edit.

import { begin, type Context as ContextOf, end, forget, type Input as InputOf, keep, omit, outdate, type Problem, type Program, put, reduce as reduceWith, remove, repeat, type Request, reset, type Resource, set, type Snapshot as SnapshotOf, sorted, update, without, type Work as WorkOf } from '../generator/runtime.ts';

export type Delta = MessageDeltaPayload;
export type Held = { message: Message | null; runId: string | null; sending: { error: string | null; } | null; status: 'live' | 'settled' | 'deleted'; applied: number | null; dirtySince: number | null; buffered: Delta[]; };
export type Session = { id: string; watchers: number; loaded: boolean; stale: boolean; error: string | null; hasMore: boolean; runs: { [key: string]: Run }; messages: { [key: string]: Held }; context: AgentContextUsage | null; mode: MessageMode | null; slashCommands: SlashCommand[]; draft: AgentDraftSnapshot; typing: boolean; };
export type Message = UserMessage | AgentMessage | SystemMessage | ServiceMessage;
export interface UserMessage {
  id: Cuid2;
  role: 'user';
  createdAt: Timestamp;
  content: MessageBlock[];
  metadata: MessageMetadata;
  clientMetadata?: ClientMetadata;
  quote?: MessageQuote;
  quickReply?: unknown;
  profile?: string | null;
  status: 'pending' | 'accepted';
  delivery: MessageDelivery;
  mode: MessageMode;
  runId: Cuid2 | null;
}
export type Cuid2 = string;
export type Timestamp = number;
export type MessageBlock = SendMessageBlock | { type: 'image'; mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'; blob: string; };
export type SendMessageBlock = TextBlock | ImageBlock | FileBlock | StickerBlock | ToolCallRequestBlock | ReasoningBlock | ToolCallBlock | ConfigurationBlock | CompactionBlock | LegacyMessageBlock;
export interface TextBlock {
  type: 'text';
  text: string;
}
export interface ImageBlock {
  type: 'image';
  mimeType: string;
  data: string;
}
export interface FileBlock {
  type: 'file';
  attachment: AttachmentId;
  name: AttachmentName;
  mimeType?: string;
  size?: AttachmentSize;
  kind?: AttachmentKind;
  width?: number;
  height?: number;
  durationMs?: number;
  thumbhash?: string;
  scale?: number;
  preview?: MediaPreview;
  animated?: true;
  sticker?: StickerMark;
}
export type AttachmentId = string;
export type AttachmentName = string;
export type AttachmentSize = number;
export type AttachmentKind = 'image' | 'video' | 'document' | 'file' | string;
export interface MediaPreview {
  width: number;
  height: number;
}
export interface StickerMark {
  description: string;
  emoji: string[];
  stickerId?: string;
  packId?: string;
}
export interface StickerBlock {
  type: 'sticker';
  stickerId: string;
}
export interface ToolCallRequestBlock {
  arguments?: { [key: string]: ClientMetadataValue };
  name: string;
  type: 'tool_call_request';
}
export type ClientMetadataValue = (string | number | boolean | ClientMetadataValue[] | { [key: string]: ClientMetadataValue }) | null;
export interface ReasoningBlock {
  type: 'reasoning';
  text: string;
}
export type ToolCallBlock = UnreviewedToolCallBlock | ReviewedToolCallBlock;
export interface UnreviewedToolCallBlock {
  type: 'tool_call';
  id: string;
  name: string;
  status: 'running' | 'completed' | 'failed';
  arguments?: { [key: string]: unknown };
  result?: { [key: string]: unknown };
  presentation?: ToolPresentation;
}
export type ToolPresentation = ExplorationPresentation | ExecCommandPresentation | BackgroundTerminalInteractionPresentation | FileDiffPresentation | SearchPresentation | AgentSpawnPresentation | MediaPresentation | GenUiPresentation | ArtifactPresentation | PagePresentation | UserInputPresentation | LegacyToolPresentation;
export interface ExplorationPresentation {
  operations: ExplorationOperation[];
  type: 'exploration';
}
export type ExplorationOperation = { kind: 'list'; target: string; } | { kind: 'read'; name: string; } | { command: string; kind: 'search'; path?: string; query?: string; };
export interface ExecCommandPresentation {
  command: string;
  output?: string | null;
  terminalId?: Cuid2 | null;
  type: 'exec_command';
}
export interface BackgroundTerminalInteractionPresentation {
  command: string;
  input: string;
  terminalId: Cuid2;
  type: 'background_terminal_interaction';
}
export interface FileDiffPresentation {
  files: FileDiff[];
  omittedFiles?: number;
  type: 'file_diff';
}
export interface FileDiff {
  added: number;
  deleted: number;
  hunks: FileDiffHunk[];
  kind: 'add' | 'delete' | 'update';
  language?: string;
  omittedLines?: number;
  path: string;
}
export interface FileDiffHunk {
  lines: FileDiffLine[];
  newStart: number;
  oldStart: number;
}
export interface FileDiffLine {
  kind: 'context' | 'add' | 'delete';
  text: string;
}
export interface SearchPresentation {
  query: string;
  sources?: SearchSource[];
  target: 'web' | 'x';
  type: 'search';
}
export interface SearchSource {
  title: string;
  url: string;
}
export interface AgentSpawnPresentation {
  type: 'agent_spawn';
  model?: AgentSpawnModel;
  agentId?: Cuid2;
}
export interface AgentSpawnModel {
  modelId: string;
  providerId: string;
  name: string;
}
export interface MediaPresentation {
  type: 'media';
  items: MediaItem[];
  layout?: MediaLayout;
}
export type MediaItem = MediaImageItem | MediaFileItem;
export interface MediaImageItem {
  id?: MediaId;
  kind: 'image';
  name: MediaItemName;
  mimeType: MediaItemMimeType;
  size: MediaItemSize;
  width: MediaItemDimension;
  height: MediaItemDimension;
  thumbhash: MediaItemThumbhash;
  preview?: MediaPreview;
  animated?: true;
  scale?: number;
  source?: MediaItemSource;
  sticker?: StickerMark;
}
export type MediaId = AttachmentId;
export type MediaItemName = string;
export type MediaItemMimeType = string;
export type MediaItemSize = number;
export type MediaItemDimension = number;
export type MediaItemThumbhash = string;
export interface MediaItemSource {
  path: string;
  absolutePath: string;
}
export interface MediaFileItem {
  id?: MediaId;
  kind: AttachmentKind;
  name: MediaItemName;
  mimeType: MediaItemMimeType;
  size: MediaItemSize;
  width?: MediaItemDimension;
  height?: MediaItemDimension;
  durationMs?: number;
  thumbhash?: MediaItemThumbhash;
  preview?: MediaPreview;
  scale?: number;
  source?: MediaItemSource;
  animated?: true;
}
export type MediaLayout = { type: 'columns'; columns: 1 | 2; } | { type: 'tree'; root: MediaLayoutNode[]; };
export type MediaLayoutNode = { type: 'element'; tag: MediaLayoutTag; style?: MediaLayoutStyle; children: MediaLayoutNode[]; } | { type: 'item'; index: number; alt?: string; style?: MediaLayoutStyle; } | { type: 'text'; text: string; } | { type: 'break'; };
export type MediaLayoutTag = 'div' | 'section' | 'figure' | 'figcaption' | 'p' | 'span' | 'strong' | 'em' | 'code';
export type MediaLayoutStyle = { [key: string]: string };
export interface GenUiPresentation {
  type: 'gen_ui';
  document: GenUiRenderDocument;
  images?: GenUiImage[];
  widget?: { id: string; name: string; };
}
export interface GenUiRenderDocument {
  genuiRender: 1;
  compiler: string;
  fallback?: string;
  root: ElementKey;
  elements: { [key: string]: GenUiRenderElement };
}
export type ElementKey = string;
export interface GenUiRenderElement {
  type: string;
  props: { [key: string]: unknown };
  children?: ElementKeys;
  slots?: { [key: string]: ElementKeys };
}
export type ElementKeys = ElementKey[];
export interface GenUiImage {
  file: string;
  digest: string;
  mimeType: string;
  size: number;
  width: number;
  height: number;
  thumbhash: string;
}
export interface ArtifactPresentation {
  type: 'artifact';
  artifactId: Cuid2;
  version: number;
  artifactType: ArtifactType;
  title: ArtifactTitle;
  shows?: ArtifactPresentationShows;
}
export type ArtifactType = 'markdown' | 'html' | 'image' | 'image_series' | 'video' | 'model' | 'document' | 'gen_ui' | 'todo' | 'rich_document' | 'calendar';
export type ArtifactTitle = string;
export type ArtifactPresentationShows = 'latest' | 'version';
export interface PagePresentation {
  type: 'page';
  url: string;
  title: string;
  display: ArtifactDisplay | null;
}
export type ArtifactDisplay = 'inline_compact' | 'inline_expanded' | 'side';
export interface UserInputPresentation {
  type: 'user_input';
  context?: string;
  questions: UserInputPresentationQuestion[];
  answers: { [key: string]: string[] };
}
export interface UserInputPresentationQuestion {
  id: string;
  header: string;
  question: string;
  multiSelect: boolean;
  options: { label: string; description: string; }[];
}
export interface LegacyToolPresentation {
  type: 'ui' | 'quick_replies';
}
export interface ReviewedToolCallBlock {
  type: 'tool_call';
  id: string;
  name: string;
  status: 'running' | 'completed' | 'failed';
  arguments?: { [key: string]: unknown };
  result?: { [key: string]: unknown };
  presentation?: ToolPresentation;
  elevated: boolean;
  review: ToolPermissionReview;
}
export type ToolPermissionReview = { outcome: 'allowed'; reason: string; risk: ToolPermissionRisk; userAuthorization: ToolPermissionUserAuthorization; } | { outcome: 'denied'; reason: string; risk: ToolPermissionRisk; userAuthorization: ToolPermissionUserAuthorization; } | { outcome: 'unproven'; kind: 'timed_out' | 'unavailable'; reason: string; };
export type ToolPermissionRisk = 'low' | 'medium' | 'high' | 'critical';
export type ToolPermissionUserAuthorization = 'unknown' | 'low' | 'medium' | 'high';
export interface ConfigurationBlock {
  type: 'configuration';
  before: MessageMode | null;
  after: MessageMode;
  beforeMessageId: Cuid2 | null;
}
export interface MessageMode {
  providerId: string;
  providerType?: string;
  account?: MessageAccount | null;
  modelId: string;
  effort: Effort;
  serviceTier: ServiceTier | null;
  permissionMode: PermissionMode;
}
export interface MessageAccount {
  id: string;
  label?: string;
}
export type Effort = string;
export type ServiceTier = string;
export type PermissionMode = 'read_only' | 'workspace_write' | 'auto' | 'full_access';
export type CompactionBlock = RunningCompactionBlock | CompletedCompactionBlock | FailedCompactionBlock;
export interface RunningCompactionBlock {
  type: 'compaction';
  trigger: CompactionTrigger;
  tokensBefore: number | null;
  startedAt: Timestamp;
  status: 'running';
  tokensAfter: null;
  failureReason: null;
  completedAt: null;
}
export type CompactionTrigger = 'manual' | 'automatic';
export interface CompletedCompactionBlock {
  type: 'compaction';
  trigger: CompactionTrigger;
  tokensBefore: number | null;
  startedAt: Timestamp;
  status: 'completed';
  tokensAfter: number | null;
  failureReason: null;
  completedAt: Timestamp;
}
export interface FailedCompactionBlock {
  type: 'compaction';
  trigger: CompactionTrigger;
  tokensBefore: number | null;
  startedAt: Timestamp;
  status: 'failed';
  tokensAfter: null;
  failureReason: string;
  completedAt: Timestamp;
}
export interface LegacyMessageBlock {
  type: 'ui' | 'action' | 'quick_replies';
}
export interface MessageMetadata {
  providerId?: string;
  modelId?: string;
  senderAgentId?: Cuid2;
  senderAgentTextShort?: string;
  senderAgentExplanation?: string;
  userId?: UserId | ExternalUserId;
  external?: true;
}
export type UserId = string;
export type ExternalUserId = string;
export type ClientMetadata = { [key: string]: ClientMetadataValue };
export type MessageQuote = StoryQuote;
export interface StoryQuote {
  kind: 'story';
  storyId: Cuid2;
  agentId: Cuid2;
  userId: UserId | null;
  caption: string | null;
  expiresAt: number;
  frame: { mimeType: string; thumbhash?: string; } | null;
}
export type MessageDelivery = 'queue' | 'steer';
export interface AgentMessage {
  id: Cuid2;
  role: 'agent';
  createdAt: Timestamp;
  content: MessageBlock[];
  metadata: MessageMetadata;
}
export interface SystemMessage {
  id: Cuid2;
  role: 'system';
  createdAt: Timestamp;
  content: MessageBlock[];
  metadata: MessageMetadata;
}
export interface ServiceMessage {
  id: Cuid2;
  role: 'service';
  createdAt: Timestamp;
  content: MessageBlock[];
  metadata: MessageMetadata;
  error?: MessageError;
  failure?: MessageFailure;
  notice?: ServiceNotice;
}
export interface MessageError {
  code: string;
  mode: MessageMode | null;
  credentialSource: CredentialSource | null;
  recovery: ErrorRecovery;
}
export interface CredentialSource {
  kind: string;
  location: string;
  host: string | null;
}
export interface ErrorRecovery {
  steps: string[];
  actions: ErrorRecoveryAction[];
  commands?: ErrorRecoveryCommand[];
}
export type ErrorRecoveryAction = string;
export interface ErrorRecoveryCommand {
  label: string;
  command: string;
}
export type MessageFailure = KnownMessageFailure | OtherFailure;
export type KnownMessageFailure = SigninMissingFailure | UsageLimitFailure | NoAccountAvailableFailure | RateLimitedFailure | ProviderUnavailableFailure | NetworkFailure | ProviderDisabledFailure | ContextTooLongFailure | InternalFailure;
export interface SigninMissingFailure {
  message: string;
  fallbackProviders: MessageFailureFallback[];
  resolution?: MessageFailureResolution;
  kind: 'signin_missing';
  provider: MessageFailureProvider;
  product: string | null;
  command: string | null;
}
export interface MessageFailureFallback {
  providerId: string;
  providerLabel: string;
  modelId: string;
  usedPercent: number | null;
  usageWindow: string | null;
  group: string;
}
export type MessageFailureResolution = RetriedResolution | SwitchedResolution | { at: Timestamp; action: string; };
export interface RetriedResolution {
  at: Timestamp;
  action: 'retried';
}
export interface SwitchedResolution {
  at: Timestamp;
  action: 'switched';
  providerId: string;
  modelId: string;
}
export interface MessageFailureProvider {
  id: string;
  type: string;
  vendorName: string;
  label: string;
}
export interface UsageLimitFailure {
  message: string;
  fallbackProviders: MessageFailureFallback[];
  resolution?: MessageFailureResolution;
  kind: 'usage_limit';
  provider: MessageFailureProvider;
  resetsAt: ResetsAt;
  creditsSpent?: true;
}
export type ResetsAt = Timestamp | null;
export interface NoAccountAvailableFailure {
  message: string;
  fallbackProviders: MessageFailureFallback[];
  resolution?: MessageFailureResolution;
  kind: 'no_account_available';
  poolName: string;
  resetsAt: ResetsAt;
  members?: PoolMemberFailure[];
}
export interface PoolMemberFailure {
  provider: MessageFailureProvider;
  reason: string;
  command: string | null;
  resetsAt: ResetsAt;
}
export interface RateLimitedFailure {
  message: string;
  fallbackProviders: MessageFailureFallback[];
  resolution?: MessageFailureResolution;
  kind: 'rate_limited';
  provider: MessageFailureProvider;
}
export interface ProviderUnavailableFailure {
  message: string;
  fallbackProviders: MessageFailureFallback[];
  resolution?: MessageFailureResolution;
  kind: 'provider_unavailable';
  provider: MessageFailureProvider;
}
export interface NetworkFailure {
  message: string;
  fallbackProviders: MessageFailureFallback[];
  resolution?: MessageFailureResolution;
  kind: 'network';
  provider: MessageFailureProvider;
}
export interface ProviderDisabledFailure {
  message: string;
  fallbackProviders: MessageFailureFallback[];
  resolution?: MessageFailureResolution;
  kind: 'provider_disabled';
  provider: MessageFailureProvider;
}
export interface ContextTooLongFailure {
  message: string;
  fallbackProviders: MessageFailureFallback[];
  resolution?: MessageFailureResolution;
  kind: 'context_too_long';
  modelId: string;
}
export interface InternalFailure {
  message: string;
  fallbackProviders: MessageFailureFallback[];
  resolution?: MessageFailureResolution;
  kind: 'internal';
  detail: string;
}
export interface OtherFailure {
  message: string;
  fallbackProviders: MessageFailureFallback[];
  resolution?: MessageFailureResolution;
  kind: string;
}
export interface ServiceNotice {
  kind: string;
  userId?: UserId;
}
export interface Run {
  id: Cuid2;
  status: RunStatus;
  reason: RunReason | null;
  startedAt: Timestamp;
  endedAt: Timestamp | null;
  usage: UsageBreakdown;
  costUsd: number | null;
  kind?: RunKind;
}
export type RunStatus = 'running' | 'completed' | 'aborted' | 'failed';
export type RunReason = 'completed' | 'steering' | 'abort' | 'error';
export type UsageBreakdown = { [key: string]: { [key: string]: ModelUsage } };
export interface ModelUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}
export type RunKind = 'standalone';
export interface Question {
  id: Cuid2;
  agentId: Cuid2;
  runId: Cuid2;
  toolCallId?: string;
  status: 'pending' | 'answered' | 'canceled';
  context?: string;
  questions: QuestionPrompt[];
  permissionRequest?: QuestionPermissionRequest;
  autoResolveAt: Timestamp | null;
  answers: { [key: string]: string[] } | null;
  version: ResourceVersion;
  createdAt: Timestamp;
  answeredAt: Timestamp | null;
}
export interface QuestionPrompt {
  id: Cuid2;
  header: string;
  question: string;
  multiSelect: boolean;
  options: QuestionOption[];
  secretRequest?: QuestionSecretRequest;
}
export interface QuestionOption {
  label: string;
  description: string;
}
export interface QuestionSecretRequest {
  suggestedId: string | null;
  description: string;
  environmentVariables: QuestionSecretRequestVariable[];
}
export interface QuestionSecretRequestVariable {
  name: string;
  description: string | null;
}
export interface QuestionPermissionRequest {
  source: 'mcp_elicitation' | 'harness';
  server: string;
  serverTitle: string;
}
export type ResourceVersion = string;
export interface AgentBootstrapResponse {
  draft: AgentDraftSnapshot;
  mode: MessageMode | null;
  slashCommands: SlashCommand[];
  profiles?: AgentProfile[];
  agent: Agent;
  context: AgentContextUsage | null;
  usage: UsageBreakdown;
  pending: UserMessage[];
  processes?: BackgroundProcess[];
  subagents?: Agent[];
  cursor: EventCursor;
}
export interface AgentDraftSnapshot {
  value: AgentDraft | null;
  updatedAt: Timestamp | null;
}
export interface AgentDraft {
  text: string;
  providerId: string;
  modelId: string;
  effort: Effort;
  serviceTier: ServiceTier | null;
  permissionMode: PermissionMode;
}
export interface SlashCommand {
  description: string;
  hasArguments: boolean;
  image?: SlashCommandImage;
  kind?: string;
  name: string;
}
export interface SlashCommandImage {
  thumbhash: string;
}
export interface AgentProfile {
  id: string;
  name: string;
  description: string;
}
export interface Agent {
  archivedAt: Timestamp | null;
  archivingAt?: Timestamp | null;
  canSendMessages?: boolean;
  compute?: AgentCompute;
  createdAt: Timestamp;
  enforcedCompute?: AgentEnforcedCompute | null;
  id: Cuid2;
  lastActivityAt?: Timestamp;
  lastCursor: EventCursor;
  managedByAnotherAgent?: boolean;
  orderKey: string | null;
  parentAgentId: Cuid2 | null;
  pendingQuestionId: Cuid2 | null;
  processes: { running: number; };
  status: AgentStatus;
  statusLine?: AgentStatusLine | null;
  subagents: { running: number; total: number; };
  subtask?: boolean;
  subtasks?: Agent[];
  subtaskOrderKey?: string | null;
  title: string | null;
  titleStatus: 'idle' | 'ready';
  totalTokens?: number | null;
  unread: AgentUnread | null;
  updatedAt: Timestamp;
  userVisible?: boolean;
  version: ResourceVersion;
  wait?: AgentWait | null;
  retrying?: AgentRetrying | null;
  workspaceId: Cuid2;
}
export type AgentCompute = { type: 'none'; } | { type: 'pool'; poolId: string; label?: string; status?: ComputeStatus; } | { type: 'runner'; runnerId: string; label?: string; status?: ComputeStatus; };
export type ComputeStatus = 'online' | 'offline';
export type AgentEnforcedCompute = { type: 'pool'; poolId: string; } | { type: 'runner'; runnerId: string; };
export type EventCursor = string;
export type AgentStatus = 'idle' | 'thinking' | 'working' | 'generating_tools' | 'running_tools';
export interface AgentStatusLine {
  text: string;
  updatedAt: Timestamp;
}
export interface AgentUnread {
  reason: string;
  since: Timestamp;
  count?: UnreadCount;
}
export type UnreadCount = number;
export interface AgentWait {
  startedAt: number;
  dueAt: number;
}
export interface AgentRetrying {
  attempt: number;
  maxAttempts: number;
  kind: string;
  vendorName: string;
}
export interface AgentContextUsage {
  approximate: boolean;
  contextTokens: number;
  contextWindow: number | null;
  modelId: string | null;
  providerId: string;
}
export interface BackgroundProcess {
  id: Cuid2;
  agentId: Cuid2;
  command: string;
  status: 'running' | 'exited';
  exitCode: number | null;
  version: ResourceVersion;
  startedAt: Timestamp;
  endedAt: Timestamp | null;
}
export interface MessageHistoryResponse {
  cursor: EventCursor;
  hasMore: boolean;
  hasMoreBefore?: boolean;
  hasMoreAfter?: boolean;
  anchorPending?: boolean;
  runs: HistoryRun[];
  artifacts?: Artifact[];
  linkPreviews?: LinkPreview[];
}
export interface HistoryRun {
  id: Cuid2;
  status: RunStatus;
  reason: RunReason | null;
  startedAt: Timestamp;
  endedAt: Timestamp | null;
  usage: UsageBreakdown;
  costUsd: number | null;
  kind?: RunKind;
  messages: Message[];
}
export interface Artifact {
  background?: ArtifactBackground | null;
  cover?: ArtifactCover | null;
  createdAt: Timestamp;
  createdBy: ArtifactAuthor;
  deletedAt: Timestamp | null;
  deletedBy: ArtifactAuthor | null;
  deletedSource: ArtifactSource | null;
  display?: ArtifactDisplay | null;
  entry: ArtifactFile;
  fileCount: number;
  id: Cuid2;
  image?: ArtifactImage | null;
  latestMajor?: number;
  latestMinor?: number;
  latestVersion: number;
  live?: ArtifactLive | null;
  promptDocument?: ArtifactPromptDocument | null;
  size: number;
  source: ArtifactSource | null;
  status: 'active' | 'deleted';
  summary?: ArtifactSummary | null;
  title: ArtifactTitle;
  type: ArtifactType;
  updatedAt: Timestamp;
  updatedBy: ArtifactAuthor;
  updatedSource: ArtifactSource | null;
  version: ResourceVersion;
}
export type ArtifactBackground = string;
export interface ArtifactCover {
  mimeType: string;
  path: ArtifactPath;
  kind?: AttachmentKind;
  animated?: true;
  scale?: number;
  durationMs?: number;
  width: number;
  height: number;
  aspect: ArtifactCoverAspect;
  thumbhash?: string | null;
  preview?: ArtifactFilePreview;
}
export type ArtifactPath = string;
export type ArtifactCoverAspect = 'wide' | 'square' | string;
export interface ArtifactFilePreview {
  width: number;
  height: number;
}
export type ArtifactAuthor = ArtifactAgentAuthor | ArtifactUserAuthor;
export interface ArtifactAgentAuthor {
  agentId: Cuid2;
  botId: Cuid2 | null;
  kind: 'agent';
}
export interface ArtifactUserAuthor {
  kind: 'user';
  userId: UserId | null;
}
export type ArtifactSource = ArtifactBotSource | ArtifactTaskSource | ArtifactProjectSource | ArtifactWorkspaceSource | ArtifactAgentSource;
export interface ArtifactBotSource {
  agentId: Cuid2 | null;
  botId: Cuid2;
  kind: 'bot';
}
export interface ArtifactTaskSource {
  agentId: Cuid2 | null;
  kind: 'task';
  taskId: Cuid2;
}
export interface ArtifactProjectSource {
  agentId: Cuid2 | null;
  kind: 'project';
  projectId: Cuid2;
}
export interface ArtifactWorkspaceSource {
  agentId: Cuid2 | null;
  kind: 'workspace';
  projectId: Cuid2;
  workspaceId: Cuid2;
}
export interface ArtifactAgentSource {
  agentId: Cuid2;
  kind: 'agent';
}
export interface ArtifactFile {
  mimeType: string;
  path: ArtifactPath;
  sha256: ArtifactSha256;
  size: number;
  kind?: AttachmentKind;
  animated?: true;
  scale?: number;
  width?: number;
  height?: number;
  durationMs?: number;
  thumbhash?: string;
  preview?: ArtifactFilePreview;
}
export type ArtifactSha256 = string;
export interface ArtifactImage {
  thumbhash: string;
}
export interface ArtifactLive {
  url: ArtifactUrl;
  networkId: NetworkId;
}
export type ArtifactUrl = string;
export type NetworkId = string;
export interface ArtifactPromptDocument {
  description: string;
  name?: ArtifactTitle;
}
export type ArtifactSummary = string;
export interface LinkPreview {
  url: string;
  kind: 'page' | 'image' | 'video' | 'none';
  resolvedAt: Timestamp;
  siteName?: string;
  title?: string;
  description?: string;
  image?: { digest: string; width: number; height: number; thumbhash: string; };
}
export interface AgentActivityResponse {
  subagents: Agent[];
  processes: BackgroundProcess[];
}
export interface PendingQuestionResponse {
  question: Question | null;
}
export interface SendMessageResponse {
  message: UserMessage;
  cursor: EventCursor;
}
export interface AgentDraftResponse {
  draft: AgentDraftSnapshot;
}
export interface DesktopBootstrapResponse {
  archivedAgents?: Agent[];
  bots?: Bot[];
  chiefOfStaff?: { botId: Cuid2; name: BotName; } | null;
  config: DaemonConfig;
  health?: HealthResponse;
  cursor: EventCursor;
  cloud?: Cloud;
  happyIntegration?: HappyIntegration;
  onboarding: OnboardingState;
  profile: Profile;
  projects: Project[];
  taskMemberships?: TaskMembership[];
  tasks?: Task[];
  surfaces?: Surface[];
  feedUnread?: number;
  teammates?: User[];
  userSettings?: StoredUserSetting[];
  workspaces: Workspace[];
}
export interface Bot {
  agent: Agent;
  archivedAt: Timestamp | null;
  avatar: BotAvatar | null;
  compute: Compute;
  createdAt: Timestamp;
  id: Cuid2;
  isAdmin?: boolean;
  name: BotName;
  shortName?: BotName;
  orderKey: string;
  status: 'active' | 'archived';
  systemKey?: BotSystemKey | null;
  updatedAt: Timestamp;
  username: BotUsername;
  version: ResourceVersion;
  workspaceId: Cuid2;
}
export interface BotAvatar {
  kind: 'image';
  source: 'user' | 'generated';
  thumbhash: string;
}
export type Compute = HostCompute | DockerCompute | RunnerCompute;
export interface HostCompute {
  path: string;
  type: 'host';
}
export interface DockerCompute {
  image: string;
  path?: string;
  runnerId?: RunnerId;
  type: 'docker';
}
export type RunnerId = string;
export interface RunnerCompute {
  path: string | null;
  runnerId: RunnerId;
  type: 'runner';
}
export type BotName = string;
export type BotSystemKey = string;
export type BotUsername = string;
export interface DaemonConfig {
  api?: ApiConfig;
  node?: NodeConfig;
  defaults: ConfigDefaults;
  features: ConfigFeatures;
  mcpServers: { [key: string]: McpServerConfig };
  models: { [key: string]: ModelDefinition };
  mobileConnector?: MobileConnectorConfig;
  network: NetworkConfig;
  p2p: P2pConfig;
  permissions: PermissionsConfig;
  presence: PresenceConfig;
  providers: { [key: string]: ProviderConfig };
  settings: DaemonSettings | { [key: string]: unknown };
  theme: ThemeConfig;
  voice?: VoiceConfig;
  workspace: WorkspaceConfig;
  compute?: { idleDetachMinutes: number; };
  tasks?: { autoArchiveMinutes: number; };
  featureFlags?: unknown;
  operatorSettings?: { [key: string]: unknown };
  settingLayers?: { [key: string]: { source: string; scope: string; editable: boolean; } };
}
export interface ApiConfig {
  publicUrl?: string | null;
  localPort?: number;
}
export interface NodeConfig {
  name: NodeName;
  avatar: NodeAvatar | null;
}
export type NodeName = string;
export interface NodeAvatar {
  thumbhash: string;
}
export interface ConfigDefaults {
  effort: Effort;
  modelId: string;
  permissionMode: PermissionMode;
  providerId: string;
}
export interface ConfigFeatures {
  crossWorkspace: boolean;
  workflows: boolean;
  workspaces: boolean;
}
export interface McpServerConfig {
  enabled: boolean;
  transport: 'stdio' | 'http';
}
export interface ModelDefinition {
  autoCompactWindow?: number | null;
  contextWindow: number | null;
  defaultEffort: Effort;
  efforts: Effort[];
  name: string;
  serviceTierOptions?: ServiceTierOption[];
  serviceTiers: ServiceTier[];
}
export interface ServiceTierOption {
  id: ServiceTier | null;
  label: string;
}
export interface MobileConnectorConfig {
  publicUrl?: string | null;
  localPort?: number;
}
export interface NetworkConfig {
  allowedDomains: string[];
  allowedLoopbackPorts: number[];
  allowedPorts: number[];
  allowLocalBinding: boolean;
  deniedDomains: string[];
}
export interface P2pConfig {
  enableDirect: boolean;
  enableIroh: boolean;
  enableSsh: boolean;
  exposeApi: boolean;
  name: string;
  role: string;
}
export interface PermissionsConfig {
  protectedPaths: string[];
}
export interface PresenceConfig {
  current: string;
  fallback: string;
  states: { [key: string]: PresenceState };
}
export interface PresenceState {
  answerWaitMs: number | null;
  emoji: string;
  prompt: string;
  title: string;
}
export interface ProviderConfig {
  name?: string;
  enabled: boolean;
  hidden?: boolean;
  models: ProviderModelReference[];
  pool?: ProviderPool;
  credential?: ProviderCredential;
  origin?: string;
  type: string;
}
export interface ProviderModelReference {
  defaultEffort?: Effort;
  efforts?: Effort[];
  enabled: boolean;
  hidden?: boolean;
  id: string;
  name?: string;
  serviceTierOptions?: ServiceTierOption[];
  serviceTiers?: ServiceTier[];
}
export interface ProviderPool {
  strategy: string;
  members: string[];
}
export interface ProviderCredential {
  source: string;
  methods: string[];
  acceptsToken: boolean;
}
export interface DaemonSettings {
  compactCompletedTurns: boolean;
  completionChime: boolean;
  inferenceMaxRetries: number;
  showReasoning: boolean;
  showUsage: boolean;
  toolResultRetentionDays: number;
}
export interface ThemeConfig {
  accent: string;
  brand: string;
  error: string;
  primary: string;
  secondary: string;
  success: string;
  warning: string;
}
export interface VoiceConfig {
  controller: { providerId: string | null; modelId: string | null; effort: string | null; fastMode: boolean; speed?: VoiceSpeed | null; };
  effectiveController: { providerId: string | null; modelId: string; effort: string; serviceTier: string | null; speed?: VoiceSpeed; speeds?: VoiceSpeed[]; notice: string | null; };
  accounts?: { providerId: string; credential: 'codex_subscription' | 'openai_api_key'; name?: string; }[];
  defaultSystemPrompt: string;
  systemPromptOverride: string | null;
  effectiveSystemPrompt: string;
}
export type VoiceSpeed = 'regular' | 'fast' | 'ultrafast';
export interface WorkspaceConfig {
  keepCopiesOnArchive: boolean;
  keepWorktreesOnArchive: boolean;
  protectedSync: string[];
  setupCommands: string[];
  sync: string[];
}
export interface HealthResponse {
  capabilities?: { desktopLiveControl?: boolean; workspaceBridges?: boolean; desktopLiveCapabilities?: string[]; collaborativeDocuments?: boolean; calendarSurfaces?: boolean; systemMonitorSurfaces?: boolean; hostSystemMonitor?: boolean; chatSurfaces?: boolean; vaults?: boolean; attachments?: boolean; media?: boolean; surfaceEditing?: boolean; providerClis?: boolean; providerRoutes?: boolean; providerSignIn?: boolean; providerAccounts?: boolean; webSocketTunnels?: boolean; feed?: boolean; feedSubjectFilter?: boolean; feedViews?: boolean; feedHighlights?: boolean; collaborativeArtifacts?: boolean; artifactImages?: boolean; artifactCovers?: boolean; search?: boolean; chatUi?: unknown; messagePartials?: boolean; dailyUsage?: boolean; userEnvironment?: boolean; viewers?: boolean; viewersPresence?: boolean; artifactSecretActions?: boolean; plugins?: boolean; payments?: boolean; privateTasks?: boolean; stickers?: boolean; };
  healthy: boolean;
  instanceId?: InstanceId;
  ready: boolean;
  draining?: boolean;
  drainWaitingFor?: DrainWaitingFor[];
  drain?: DaemonDrain | null;
  shuttingDown?: boolean;
  status: 'starting' | 'ready';
  version: DaemonVersion;
  waitingFor?: string[];
}
export type InstanceId = string;
export interface DrainWaitingFor {
  name: string;
  count: number;
  agents?: DrainWaitingAgent[];
  truncated?: true;
}
export interface DrainWaitingAgent {
  id: string;
  stage: 'inference' | 'tools' | 'compaction' | 'settlement';
}
export type DaemonDrain = { intent: 'restart'; cause: DaemonDrainCause; currentVersion: string; targetVersion: DaemonDrainVersion | null; startedAt: Timestamp; } | { intent: 'shutdown'; cause: DaemonDrainCause; currentVersion: string; targetVersion: null; startedAt: Timestamp; };
export type DaemonDrainCause = 'reload' | 'update' | 'stop' | 'signal' | 'api';
export type DaemonDrainVersion = string;
export interface DaemonVersion {
  daemon: string;
  protocol: number;
}
export type Cloud = CloudDisconnected | CloudAuthorizing | CloudConnected;
export interface CloudDisconnected {
  updatedAt: Timestamp;
  version: ResourceVersion;
  authorization: null;
  environment: null;
  error: CloudError | null;
  status: 'disconnected';
  user: null;
}
export interface CloudError {
  code: string;
  message: string;
}
export interface CloudAuthorizing {
  updatedAt: Timestamp;
  version: ResourceVersion;
  authorization: CloudAuthorization;
  environment: CloudEnvironment;
  error: null;
  status: 'authorizing';
  user: null;
}
export interface CloudAuthorization {
  expiresAt: Timestamp;
  url: string;
}
export type CloudEnvironment = 'production' | 'staging';
export interface CloudConnected {
  updatedAt: Timestamp;
  version: ResourceVersion;
  authorization: null;
  environment: CloudEnvironment;
  error: null;
  status: 'connected';
  user: CloudUser;
}
export interface CloudUser {
  email: string;
  firstName: string | null;
  id: string;
  lastName: string | null;
}
export type HappyIntegration = { updatedAt: Timestamp; version: ResourceVersion; authorization: null; configured: boolean; error: null; status: 'disabled'; } | { updatedAt: Timestamp; version: ResourceVersion; authorization: null; configured: boolean; error: HappyIntegrationError | null; status: 'disconnected'; } | { updatedAt: Timestamp; version: ResourceVersion; authorization: HappyIntegrationAuthorization; configured: false; error: null; status: 'pairing'; } | { updatedAt: Timestamp; version: ResourceVersion; authorization: null; configured: true; error: null; status: 'connecting'; } | { updatedAt: Timestamp; version: ResourceVersion; authorization: null; configured: true; error: null; status: 'connected'; } | { updatedAt: Timestamp; version: ResourceVersion; authorization: null; configured: boolean; error: HappyIntegrationError; status: 'failed'; };
export interface HappyIntegrationError {
  code: string;
  message: string;
}
export interface HappyIntegrationAuthorization {
  data: string;
  expiresAt: Timestamp;
  kind: 'qr';
}
export interface OnboardingState {
  completed: boolean;
  steps: { profile: { done: boolean; }; project: { done: boolean; }; providers: { done: boolean; signedIn: string[]; }; };
}
export interface Profile {
  email: string | null;
  name: string | null;
  photo: ProfilePhoto | null;
  role?: string | null;
  follows?: string | null;
  userId?: UserId | null;
  updatedAt: Timestamp;
  version: ResourceVersion;
}
export interface ProfilePhoto {
  thumbhash: string;
}
export interface Project {
  agents: Agent[];
  archivedAt: Timestamp | null;
  avatar: ProjectAvatar | null;
  compute: Compute;
  createdAt: Timestamp;
  defaultBranch: string | null;
  description: string | null;
  git: GitSummary | null;
  id: Cuid2;
  initialization: InitializationState;
  name: string;
  nameSource: 'folder' | 'user';
  orderKey: string;
  remoteSource: RemoteSource | null;
  settings: ProjectSettings;
  status: 'active' | 'archived';
  updatedAt: Timestamp;
  version: ResourceVersion;
  worktreeSupport: 'supported' | 'unsupported' | 'unknown';
  worktreeUnsupportedReason?: string;
  workspaceSetupCommands?: string[];
}
export type ProjectAvatar = BotAvatar | { kind: 'home'; };
export interface GitSummary {
  ahead: number;
  behind: number;
  branch?: string | null;
  detached: boolean;
  head: string;
  upstream: string | null;
}
export interface InitializationState {
  attempt: number;
  error: string | null;
  status: 'initializing' | 'ready' | 'failed';
}
export type RemoteSource = { kind: 'github'; repository: string; } | { kind: 'git'; url: string; };
export interface ProjectSettings {
  defaultWorkspaceCompute: ComputeSelection;
  workspaceInitialPrompt?: string | null;
}
export type ComputeSelection = { type: 'host'; } | { image: string; runnerId?: RunnerId; type: 'docker'; } | { runnerId: RunnerId; type: 'runner'; };
export interface TaskMembership {
  joinedAt: Timestamp;
  unread?: TaskMembershipUnread | null;
  orderKey: string;
  taskId: Cuid2;
  userId: UserId | null;
}
export interface TaskMembershipUnread {
  reason: string;
  since: Timestamp;
  agentId?: Cuid2;
  note?: string;
  userId?: UserId;
  count?: UnreadCount;
}
export interface Task {
  agent: Agent;
  avatar?: EntityAvatar | null;
  archivedAt: Timestamp | null;
  archivingAt?: Timestamp | null;
  canArchive?: boolean;
  compute: Compute;
  createdAt: Timestamp;
  creatorAgentId: Cuid2 | null;
  draft?: boolean;
  folderName: TaskFolderName;
  id: Cuid2;
  name: TaskName;
  private?: boolean;
  selfDestructAt?: Timestamp | null;
  shortName?: TaskName;
  ownerUserId: UserId | null;
  ownerLeftAt?: Timestamp | null;
  status: 'active' | 'archiving' | 'archived';
  updatedAt: Timestamp;
  version: ResourceVersion;
  workspaceId: Cuid2;
}
export interface EntityAvatar {
  kind: 'image';
  source: 'user' | 'generated';
  thumbhash: string;
}
export type TaskFolderName = string;
export type TaskName = string;
export interface Surface {
  chatAgentId?: Cuid2 | null;
  creatorUserId?: UserId | null;
  id: SurfaceId;
  image: { thumbhash: string; } | null;
  type: string;
  members: SurfaceMember[];
  name: SurfaceName;
  promptDocument?: SurfacePromptDocument | null;
  target?: SurfaceTarget;
  updatedAt: Timestamp;
  version: ResourceVersion;
}
export type SurfaceId = string;
export interface SurfaceMember {
  joinedAt: Timestamp;
  orderKey: SurfaceOrderKey;
  userId: UserId | null;
}
export type SurfaceOrderKey = string;
export type SurfaceName = string;
export interface SurfacePromptDocument {
  description: string;
  name?: SurfaceName;
}
export type SurfaceTarget = { state: 'available'; name: SurfaceName; hasImage: boolean; version: ResourceVersion; type: 'artifact'; artifactId: Cuid2; } | { state: 'available'; name: SurfaceName; hasImage: boolean; version: ResourceVersion; type: 'bot'; botId: Cuid2; } | { state: 'available'; name: SurfaceName; version: ResourceVersion; type: 'task'; taskId: Cuid2; hasImage: false; } | { type: 'artifact' | 'bot' | 'task'; state: 'unavailable'; };
export interface User {
  id: UserId;
  name: string;
  photo: ProfilePhoto | null;
  updatedAt: Timestamp;
  version: ResourceVersion;
  kind?: UserKind;
  canLogIn?: boolean;
  role?: string | null;
  follows?: string | null;
}
export type UserKind = 'member' | 'guest';
export interface StoredUserSetting {
  key: UserSettingKey;
  value: UserSettingValue;
  updatedAt: UserSettingTimestamp;
  version: ResourceVersion;
}
export type UserSettingKey = string;
export type UserSettingValue = (string | number | boolean | UserSettingValue[] | { [key: string]: UserSettingValue }) | null;
export type UserSettingTimestamp = number;
export interface Workspace {
  agents: Agent[];
  archivedAt: Timestamp | null;
  base: WorkspaceBase | null;
  botId?: Cuid2 | null;
  compute: Compute;
  createdAt: Timestamp;
  creatorAgentId: Cuid2 | null;
  git: GitSummary | null;
  id: Cuid2;
  initialization: InitializationState;
  kind: 'root' | 'worktree' | 'copy' | 'bot' | 'task' | 'surface';
  name: string;
  nameSource: 'user' | 'generated';
  orderKey: string;
  parentId: Cuid2 | null;
  projectId: Cuid2 | null;
  serviceCleanup?: WorkspaceServiceCleanup | null;
  status: 'active' | 'archiving' | 'archived';
  taskId?: Cuid2;
  surfaceId?: SurfaceId;
  subtaskAgentId?: Cuid2 | null;
  updatedAt: Timestamp;
  version: ResourceVersion;
}
export interface WorkspaceBase {
  commit: string;
  ref: string;
}
export interface WorkspaceServiceCleanup {
  phase: 'stopping_services' | 'removing_files' | 'blocked';
  serviceIds: Cuid2[];
  error: WorkspaceServiceError | null;
}
export interface WorkspaceServiceError {
  code: string;
  message: string;
}
export interface ConfigResponse {
  config: DaemonConfig;
}
export interface ProfileResponse {
  profile: Profile;
}
export interface AgentCreatedPayload {
  mutationId?: string;
  agent: Agent;
}
export interface AgentUpdatedPayload {
  previousVersion: ResourceVersion;
  version: ResourceVersion;
  changes: AgentChanges;
  mutationId?: string;
  agentId: Cuid2;
}
export interface AgentChanges {
  archivedAt?: Timestamp | null;
  archivingAt?: Timestamp | null;
  canSendMessages?: boolean;
  compute?: AgentCompute;
  createdAt?: Timestamp;
  enforcedCompute?: AgentEnforcedCompute | null;
  id?: Cuid2;
  lastActivityAt?: Timestamp;
  lastCursor?: EventCursor;
  managedByAnotherAgent?: boolean;
  orderKey?: string | null;
  parentAgentId?: Cuid2 | null;
  pendingQuestionId?: Cuid2 | null;
  processes?: { running: number; };
  status?: AgentStatus;
  statusLine?: AgentStatusLine | null;
  subagents?: { running: number; total: number; };
  subtask?: boolean;
  subtasks?: Agent[];
  subtaskOrderKey?: string | null;
  title?: string | null;
  titleStatus?: 'idle' | 'ready';
  totalTokens?: number | null;
  unread?: AgentUnread | null;
  updatedAt?: Timestamp;
  userVisible?: boolean;
  version?: ResourceVersion;
  wait?: AgentWait | null;
  retrying?: AgentRetrying | null;
  workspaceId?: Cuid2;
}
export interface AgentRemovedPayload {
  agentId: Cuid2;
  previousVersion: ResourceVersion;
}
export interface AgentResponse {
  slashCommands: SlashCommand[];
  profiles?: AgentProfile[];
  agent: Agent;
}
export interface ProjectCreatedPayload {
  mutationId?: string;
  project: Project;
}
export interface ProjectUpdatedPayload {
  previousVersion: ResourceVersion;
  version: ResourceVersion;
  changes: ProjectChanges;
  mutationId?: string;
  projectId: Cuid2;
}
export interface ProjectChanges {
  agents?: Agent[];
  archivedAt?: Timestamp | null;
  avatar?: ProjectAvatar | null;
  compute?: Compute;
  createdAt?: Timestamp;
  defaultBranch?: string | null;
  description?: string | null;
  git?: GitSummary | null;
  id?: Cuid2;
  initialization?: InitializationState;
  name?: string;
  nameSource?: 'folder' | 'user';
  orderKey?: string;
  remoteSource?: RemoteSource | null;
  settings?: ProjectSettings;
  status?: 'active' | 'archived';
  updatedAt?: Timestamp;
  version?: ResourceVersion;
  worktreeSupport?: 'supported' | 'unsupported' | 'unknown';
  worktreeUnsupportedReason?: string;
  workspaceSetupCommands?: string[];
}
export interface ProjectRemovedPayload {
  previousVersion: ResourceVersion;
  projectId: Cuid2;
}
export interface ProjectResponse {
  project: Project;
}
export interface WorkspaceCreatedPayload {
  mutationId?: string;
  workspace: Workspace;
}
export interface WorkspaceUpdatedPayload {
  previousVersion: ResourceVersion;
  version: ResourceVersion;
  changes: WorkspaceChanges;
  mutationId?: string;
  workspaceId: Cuid2;
}
export interface WorkspaceChanges {
  agents?: Agent[];
  archivedAt?: Timestamp | null;
  base?: WorkspaceBase | null;
  botId?: Cuid2 | null;
  compute?: Compute;
  createdAt?: Timestamp;
  creatorAgentId?: Cuid2 | null;
  git?: GitSummary | null;
  id?: Cuid2;
  initialization?: InitializationState;
  kind?: 'root' | 'worktree' | 'copy' | 'bot' | 'task' | 'surface';
  name?: string;
  nameSource?: 'user' | 'generated';
  orderKey?: string;
  parentId?: Cuid2 | null;
  projectId?: Cuid2 | null;
  serviceCleanup?: WorkspaceServiceCleanup | null;
  status?: 'active' | 'archiving' | 'archived';
  taskId?: Cuid2;
  surfaceId?: SurfaceId;
  subtaskAgentId?: Cuid2 | null;
  updatedAt?: Timestamp;
  version?: ResourceVersion;
}
export interface WorkspaceRemovedPayload {
  previousVersion: ResourceVersion;
  workspaceId: Cuid2;
}
export interface WorkspaceResponse {
  workspace: Workspace;
}
export interface BotCreatedPayload {
  bot: Bot;
  mutationId?: MutationId;
}
export type MutationId = string;
export interface BotUpdatedPayload {
  botId: Cuid2;
  changes: BotChanges;
  mutationId?: MutationId;
  previousVersion: ResourceVersion;
  version: ResourceVersion;
}
export interface BotChanges {
  agent?: Agent;
  archivedAt?: Timestamp | null;
  avatar?: BotAvatar | null;
  compute?: Compute;
  createdAt?: Timestamp;
  id?: Cuid2;
  isAdmin?: boolean;
  name?: BotName;
  shortName?: BotName;
  orderKey?: string;
  status?: 'active' | 'archived';
  systemKey?: BotSystemKey | null;
  updatedAt?: Timestamp;
  username?: BotUsername;
  version?: ResourceVersion;
  workspaceId?: Cuid2;
}
export interface BotRemovedPayload {
  botId: Cuid2;
  previousVersion: ResourceVersion;
}
export interface BotResponse {
  bot: Bot;
}
export interface TaskCreatedPayload {
  mutationId?: MutationId;
  task: Task;
}
export interface TaskUpdatedPayload {
  changes: TaskChanges;
  mutationId?: MutationId;
  previousVersion: ResourceVersion;
  taskId: Cuid2;
  version: ResourceVersion;
}
export interface TaskChanges {
  agent?: Agent;
  avatar?: EntityAvatar | null;
  archivedAt?: Timestamp | null;
  archivingAt?: Timestamp | null;
  canArchive?: boolean;
  compute?: Compute;
  createdAt?: Timestamp;
  creatorAgentId?: Cuid2 | null;
  draft?: boolean;
  folderName?: TaskFolderName;
  id?: Cuid2;
  name?: TaskName;
  private?: boolean;
  selfDestructAt?: Timestamp | null;
  shortName?: TaskName;
  ownerUserId?: UserId | null;
  ownerLeftAt?: Timestamp | null;
  status?: 'active' | 'archiving' | 'archived';
  updatedAt?: Timestamp;
  version?: ResourceVersion;
  workspaceId?: Cuid2;
}
export interface TaskDeletedPayload {
  taskId: Cuid2;
}
export interface TaskResponse {
  membership: TaskMembership | null;
  task: Task;
}
export interface QuestionCreatedPayload {
  mutationId?: string;
  question: Question;
}
export interface QuestionUpdatedPayload {
  previousVersion: ResourceVersion;
  version: ResourceVersion;
  changes: QuestionChanges;
  mutationId?: string;
  questionId: Cuid2;
}
export interface QuestionChanges {
  id?: Cuid2;
  agentId?: Cuid2;
  runId?: Cuid2;
  toolCallId?: string;
  status?: 'pending' | 'answered' | 'canceled';
  context?: string;
  questions?: QuestionPrompt[];
  permissionRequest?: QuestionPermissionRequest;
  autoResolveAt?: Timestamp | null;
  answers?: { [key: string]: string[] } | null;
  version?: ResourceVersion;
  createdAt?: Timestamp;
  answeredAt?: Timestamp | null;
}
export interface ProcessStartedPayload {
  mutationId?: string;
  process: BackgroundProcess;
}
export interface ProcessUpdatedPayload {
  previousVersion: ResourceVersion;
  version: ResourceVersion;
  changes: BackgroundProcessChanges;
  mutationId?: string;
  processId: Cuid2;
}
export interface BackgroundProcessChanges {
  id?: Cuid2;
  agentId?: Cuid2;
  command?: string;
  status?: 'running' | 'exited';
  exitCode?: number | null;
  version?: ResourceVersion;
  startedAt?: Timestamp;
  endedAt?: Timestamp | null;
}
export interface MessageCreatedPayload {
  mutationId?: string;
  agentId: Cuid2;
  runId: Cuid2 | null;
  message: Message;
}
export interface MessageUpdatedPayload {
  mutationId?: string;
  agentId: Cuid2;
  runId: Cuid2;
  message: Message;
  seq?: number;
}
export interface MessagePartialPayload {
  agentId: Cuid2;
  runId: Cuid2;
  message: Message;
  seq: number;
}
export interface MessageDeltaPayload {
  agentId: Cuid2;
  runId: Cuid2;
  messageId: Cuid2;
  blockIndex: number;
  offset: number;
  append: string;
  seq?: number;
  firstSeq?: number;
}
export interface MessageDeletedPayload {
  agentId: Cuid2;
  runId: Cuid2;
  messageId: Cuid2;
}
export interface RunStartedPayload {
  mutationId?: string;
  agentId: Cuid2;
  run: Run;
  acceptedMessageIds: Cuid2[];
}
export interface RunBoundaryPayload {
  mutationId?: string;
  agentId: Cuid2;
  finishedRun: Run;
  startedRun: Run;
  acceptedMessageIds: Cuid2[];
}
export interface RunFinishedPayload {
  mutationId?: string;
  agentId: Cuid2;
  run: Run;
}
export interface AgentContextUpdatedPayload {
  agentId: Cuid2;
  context: AgentContextUsage | null;
}
export interface AgentSlashCommandsUpdatedPayload {
  mutationId?: string;
  agentId: Cuid2;
  slashCommands: SlashCommand[];
}
export interface AgentDraftUpdatedPayload {
  mutationId?: string;
  agentId: Cuid2;
  draft: AgentDraftSnapshot;
}
export interface TaskMembershipPayload {
  membership: TaskMembership;
  mutationId?: MutationId;
}
export interface GitUpdatedPayload {
  workspaceId: Cuid2;
  git: GitState;
}
export interface GitState {
  facts: GitSummary;
  comparison: 'ready' | 'unavailable';
  base: string | null;
  changedFiles: number;
  insertions: number;
  deletions: number;
  countsExact: boolean;
  conflicted: boolean;
  files: GitFileChange[];
  filesTruncated: boolean;
  scannedAt: Timestamp;
}
export interface GitFileChange {
  path: string;
  status: GitFileStatus;
  staged: boolean;
  unstaged: boolean;
  binary: boolean;
  insertions: number;
  deletions: number;
}
export type GitFileStatus = 'added' | 'modified' | 'deleted' | 'renamed' | 'copied' | 'untracked' | 'conflicted' | 'type_changed' | 'submodule';
export interface ConfigUpdatedPayload {

}
export type ProfileUpdatedPayload = { mutationId?: string; profile: Profile; } | { mutationId?: string; userId: Cuid2; };
export interface DaemonDrainingPayload {
  daemonId: Cuid2;
  draining: true;
  drain?: DaemonDrain;
}

export interface State {
  sessions: { [key: string]: Session };
  /** The person's own place in each task. */
  memberships: { [key: string]: TaskMembership };
  /** Git, by workspace. */
  git: { [key: string]: GitState };
  connection: 'connecting' | 'live' | 'draining' | 'offline';
  /** The last event that is in this state. */
  cursor: string | null;
  /** The catalog was read, and nothing was missed since. */
  current: boolean;
  config: DaemonConfig | null;
  profile: Profile | null;
  chiefOfStaff: { botId: string; name: string; } | null;
  error: string | null;
  agents: Record<string, Omit<Agent, 'subtasks'>>;
  projects: Record<string, Omit<Project, 'agents'>>;
  workspaces: Record<string, Omit<Workspace, 'agents'>>;
  bots: Record<string, Omit<Bot, 'agent'>>;
  tasks: Record<string, Omit<Task, 'agent'>>;
  questions: Record<string, Question>;
  processes: Record<string, BackgroundProcess>;
}

export type Action =
  | { type: 'open'; agentId: string }
  | { type: 'close'; agentId: string }
  | { type: 'loadOlder'; agentId: string }
  | { type: 'send'; agentId: string; id: string; text: string; mode: MessageMode }
  | { type: 'sendAgain'; agentId: string; id: string }
  | { type: 'discard'; agentId: string; id: string }
  | { type: 'type'; agentId: string; draft: AgentDraft | null }
  | { type: 'connected'; at: string }
  | { type: 'disconnected' }
  | { type: 'draining' }
  | { type: 'lost'; at: string };

type Context = ContextOf<State>;
interface Work {
  overview: [agentId: string];
  history: [agentId: string];
  older: [agentId: string, runId: string];
  activity: [agentId: string];
  question: [agentId: string];
  missing: [agentId: string, messageId: string];
  ended: [agentId: string];
  post: [agentId: string, id: string, text: string, mode: MessageMode];
  pause: [agentId: string];
  save: [agentId: string, draft: AgentDraftSnapshot];
  home: [];
  settings: [];
  person: [];
  'read agents': [id: string];
  'read projects': [id: string];
  'read workspaces': [id: string];
  'read bots': [id: string];
  'read tasks': [id: string];
}

const start = <K extends keyof Work>(c: Context, name: K, args: Work[K]) => begin(c, program, name, args);
const stop = <K extends keyof Work>(c: Context, name: K, args: Work[K]) => end(c, program, name, args);

const getAgentBootstrap = (a: { agentId: string; }): Request => ({ method: 'GET', path: `/v0/agents/${encodeURIComponent(a.agentId)}/bootstrap`, query: {}, body: undefined });
const getMessages = (a: { agentId: string; before?: Cuid2; after?: Cuid2; around?: Cuid2; limit?: number; omitToolData?: boolean; }): Request => ({ method: 'GET', path: `/v0/agents/${encodeURIComponent(a.agentId)}/messages`, query: { before: a.before, after: a.after, around: a.around, limit: a.limit, omitToolData: a.omitToolData }, body: undefined });
const getAgentActivity = (a: { agentId: string; }): Request => ({ method: 'GET', path: `/v0/agents/${encodeURIComponent(a.agentId)}/activity`, query: {}, body: undefined });
const getPendingQuestion = (a: { agentId: string; }): Request => ({ method: 'GET', path: `/v0/agents/${encodeURIComponent(a.agentId)}/question`, query: {}, body: undefined });
const sendMessage = (a: { agentId: string; id?: Cuid2; text?: string; forward?: { channelId: string; messageId: string; }; clientMetadata?: ClientMetadata; deviceId?: string; content?: SendMessageBlock[]; quickReply?: unknown; delivery?: MessageDelivery; profile?: string | null; mode: MessageMode; }): Request => ({ method: 'POST', path: `/v0/agents/${encodeURIComponent(a.agentId)}/send`, query: {}, body: { id: a.id, text: a.text, forward: a.forward, clientMetadata: a.clientMetadata, deviceId: a.deviceId, content: a.content, quickReply: a.quickReply, delivery: a.delivery, profile: a.profile, mode: a.mode } });
const saveAgentDraft = (a: { agentId: string; draft: AgentDraft | null; updatedAt?: Timestamp; mutationId?: string; }): Request => ({ method: 'PUT', path: `/v0/agents/${encodeURIComponent(a.agentId)}/draft`, query: {}, body: { draft: a.draft, updatedAt: a.updatedAt, mutationId: a.mutationId } });
const getDesktopBootstrap = (a: {  }): Request => ({ method: 'GET', path: `/v0/bootstrap/desktop`, query: {}, body: undefined });
const getConfig = (a: {  }): Request => ({ method: 'GET', path: `/v0/config`, query: {}, body: undefined });
const getProfile = (a: {  }): Request => ({ method: 'GET', path: `/v0/profile`, query: {}, body: undefined });
const getAgent = (a: { agentId: string; }): Request => ({ method: 'GET', path: `/v0/agents/${encodeURIComponent(a.agentId)}`, query: {}, body: undefined });
const getProject = (a: { projectId: string; }): Request => ({ method: 'GET', path: `/v0/projects/${encodeURIComponent(a.projectId)}`, query: {}, body: undefined });
const getWorkspace = (a: { workspaceId: string; }): Request => ({ method: 'GET', path: `/v0/workspaces/${encodeURIComponent(a.workspaceId)}`, query: {}, body: undefined });
const getBot = (a: { botId: string; }): Request => ({ method: 'GET', path: `/v0/bots/${encodeURIComponent(a.botId)}`, query: {}, body: undefined });
const getTask = (a: { taskId: string; }): Request => ({ method: 'GET', path: `/v0/tasks/${encodeURIComponent(a.taskId)}`, query: {}, body: undefined });

/** More than this wait for no whole copy; older ones go. */
const maxBuffered = 512;
/** Runs in one page of history. */
const page = 100;
/** How long missing text may still come by itself. */
const grace = 7000;

function unknown(runId: string | null): Held {
  return { message: null, runId, sending: null, status: 'live', applied: null, dirtySince: null, buffered: [] };
}

/** A message as read from history: one of a finished run takes no more parts. */
function received(message: Message, runId: string | null, settled: boolean): Held {
  return { ...unknown(runId), message, status: (settled ? 'settled' : 'live') };
}

/** A whole copy replaces what is shown. What waited for it goes on from there. */
function whole(held: Held, message: Message, seq: number | null, now: number): Held {
  let next: Held = { ...held, message, applied: seq, dirtySince: null, buffered: [] };
  for (const delta of held.buffered) {
    next = append(next, delta, now);
  }
  return next;
}

/** The next piece of text. One already there changes nothing, and one after a gap waits. */
function append(held: Held, delta: Delta, now: number): Held {
  const last = delta.seq ?? null;
  if ((held.applied != null) && (last != null)) {
    if (last <= held.applied) {
      return held;
    }
    if ((delta.firstSeq ?? last) > (held.applied + 1)) {
      return wait(held, delta, now);
    }
  }
  const message = extended(held.message, delta);
  if (message == null) {
    return wait(held, delta, now);
  }
  let next: Held = { ...held, message, applied: last, dirtySince: null, buffered: [] };
  for (const waiting of held.buffered) {
    next = append(next, waiting, now);
  }
  return next;
}

function wait(held: Held, delta: Delta, now: number): Held {
  return { ...held, buffered: [...held.buffered, delta].slice(-maxBuffered), dirtySince: (held.dirtySince ?? now) };
}

/** `message` with the text of `delta`, or null when it does not follow what is there. */
function extended(message: Message | null, delta: Delta): Message | null {
  const block = message?.content.at(delta.blockIndex);
  if ((((message == null) || (block == null)) || (delta.blockIndex < 0)) || (delta.offset < 0)) {
    return null;
  }
  if ((block.type !== 'text') && (block.type !== 'reasoning')) {
    return null;
  }
  if (delta.offset > block.text.length) {
    return null;
  }
  const there = block.text.slice(delta.offset);
  if (there.startsWith(delta.append)) {
    return message;
  }
  if (!delta.append.startsWith(there)) {
    return null;
  }
  const text = block.text + delta.append.slice(there.length);
  return { ...message, content: message.content.with(delta.blockIndex, { ...block, text }) };
}

function settled(held: Held): Held {
  return ((held.status === 'live') && (held.message != null)) ? { ...held, status: 'settled', buffered: [] } : held;
}

function empty(id: string): Session {
  return { id, watchers: 0, loaded: false, stale: false, error: null, hasMore: false, runs: {}, messages: {}, context: null, mode: null, slashCommands: [], draft: { value: null, updatedAt: null }, typing: false };
}

function inOrder(runs: { [key: string]: Run }): Run[] {
  return sorted(Object.values(runs), (r) => r.startedAt);
}

/** What a conversation shows: its runs in order, then what waits for one. */
export function transcript(state: State, agentId: string): Held[] {
  const s = state.sessions[agentId];
  if (s == null) {
    return [];
  }
  const shown = Object.values(s.messages).filter((m) => (m.message != null));
  const ran = inOrder(s.runs).flatMap((r) => shown.filter((m) => (m.runId === r.id)));
  const waiting = sorted(shown.filter((m) => (m.runId == null)), (m) => (m.message?.createdAt ?? 0));
  return [...ran, ...waiting.filter((m) => (m.sending == null)), ...waiting.filter((m) => (m.sending != null))];
}

export function openQuestion(state: State, agentId: string): Question | null {
  const id = state.agents[agentId]?.pendingQuestionId;
  const question = (id == null) ? null : state.questions[id];
  return (question?.status === 'pending') ? question : null;
}

export function agentsIn(state: State, workspaceId: string) {
  return Object.values(state.agents).filter((a) => ((a.workspaceId === workspaceId) && (a.archivedAt == null)));
}

export function subagentsOf(state: State, agentId: string) {
  return Object.values(state.agents).filter((a) => (a.parentAgentId === agentId));
}

export function myTasks(state: State) {
  const mine = sorted(Object.values(state.memberships), (m) => m.orderKey);
  return mine.flatMap((m) => Object.values(state.tasks).filter((t) => (t.id === m.taskId)));
}

const resources = {
  agents: {
    table: 'agents',
    nested: [['subtasks', () => resources.agents]],
    keep: [],
    outdate: (c) => outdate(c, program, 'agents'),
    forget: (c, id) => forget(c, program, 'read agents', id),
    read: (c, id) => start(c, 'read agents', [id]),
  },
  projects: {
    table: 'projects',
    nested: [['agents', () => resources.agents]],
    keep: [],
    outdate: (c) => outdate(c, program, 'projects'),
    forget: (c, id) => forget(c, program, 'read projects', id),
    read: (c, id) => start(c, 'read projects', [id]),
  },
  workspaces: {
    table: 'workspaces',
    nested: [['agents', () => resources.agents]],
    keep: [],
    outdate: (c) => outdate(c, program, 'workspaces'),
    forget: (c, id) => forget(c, program, 'read workspaces', id),
    read: (c, id) => start(c, 'read workspaces', [id]),
  },
  bots: {
    table: 'bots',
    nested: [['agent', () => resources.agents]],
    keep: [],
    outdate: (c) => outdate(c, program, 'bots'),
    forget: (c, id) => forget(c, program, 'read bots', id),
    read: (c, id) => start(c, 'read bots', [id]),
  },
  tasks: {
    table: 'tasks',
    nested: [['agent', () => resources.agents]],
    keep: ['canArchive'],
    outdate: (c) => outdate(c, program, 'tasks'),
    forget: (c, id) => forget(c, program, 'read tasks', id),
    read: (c, id) => start(c, 'read tasks', [id]),
  },
  questions: {
    table: 'questions',
    nested: [],
    keep: [],
    outdate: (c) => outdate(c, program, 'questions'),
    forget: (c, id) => {},
    gap(c, held: Question) {
      start(c, 'question', [held.agentId]);
    },
  },
  processes: {
    table: 'processes',
    nested: [],
    keep: [],
    outdate: (c) => outdate(c, program, 'processes'),
    forget: (c, id) => {},
    gap(c, held: BackgroundProcess) {
      start(c, 'activity', [held.agentId]);
    },
  },
} satisfies Record<string, Resource<State>> as Record<string, Resource<State>> & Record<'agents' | 'projects' | 'workspaces' | 'bots' | 'tasks' | 'questions' | 'processes', Resource<State>>;

const steps = {
  load(c: Context, agentId: string): void {
    const key = agentId;
    const found = c.state.sessions[key];
    if (!found) return;
    let s: Session = found;
    s = keep(c, 'sessions', key, set(s, 'stale', false));
    start(c, 'overview', [agentId]);
    start(c, 'history', [agentId]);
    start(c, 'question', [agentId]);
  },
  /** Reads it again now when someone looks, else when it is next opened. */
  refresh(c: Context, agentId: string): void {
    const key = agentId;
    const found = c.state.sessions[key];
    if (!found) return;
    let s: Session = found;
    if (s.watchers > 0) {
      start(c, 'history', [agentId]);
    } else {
      s = keep(c, 'sessions', key, set(s, 'stale', true));
    }
  },
  /** A message of a person, or of the server about the run. */
  take(c: Context, agentId: string, message: Message, runId: string | null): void {
    const key = agentId;
    const found = c.state.sessions[key];
    if (!found) return;
    let s: Session = found;
    if (message.role === 'user') {
      s = keep(c, 'sessions', key, set(s, 'mode', message.mode));
    }
    s = keep(c, 'sessions', key, set(s, 'messages', set(s.messages, message.id, received(message, runId, true))));
  },
  accept(c: Context, agentId: string, ids: string[], runId: string): void {
    const key = agentId;
    const found = c.state.sessions[key];
    if (!found) return;
    let s: Session = found;
    const known = s.runs[runId] != null;
    if (known && ids.every((id) => (s.messages[id]?.runId === runId))) {
      return;
    }
    if (s.loaded && (known || ids.some((id) => ((s.messages[id] == null) || (s.messages[id]?.sending != null))))) {
      steps.refresh(c, agentId);
      s = c.state.sessions[key] ?? s;
    }
    for (const id of ids) {
      const held = s.messages[id];
      if (held?.message?.role === 'user') {
        const message = held.message;
        s = keep(c, 'sessions', key, set(s, 'messages', omit(s.messages, id)));
        s = keep(c, 'sessions', key, set(s, 'messages', set(s.messages, id, received({ ...message, status: 'accepted', runId }, runId, true))));
      }
    }
  },
  run(c: Context, agentId: string, run: Run): void {
    const key = agentId;
    const found = c.state.sessions[key];
    if (!found) return;
    let s: Session = found;
    const held = s.runs[run.id];
    const oldest = inOrder(s.runs).at(0);
    if ((((held == null) && s.hasMore) && (oldest != null)) && (run.startedAt < oldest.startedAt)) {
      return;
    }
    if (run.status === 'running') {
      if (held == null) {
        s = keep(c, 'sessions', key, set(s, 'runs', set(s.runs, run.id, run)));
      }
      return;
    }
    s = keep(c, 'sessions', key, set(s, 'runs', set(s.runs, run.id, run)));
    let incomplete: boolean = false;
    for (const [id, message] of Object.entries(s.messages)) {
      if ((message.runId === run.id) && (message.status === 'live')) {
        s = keep(c, 'sessions', key, set(s, 'messages', set(s.messages, id, settled(message))));
        incomplete = incomplete || ((message.message != null) && (message.dirtySince != null));
      }
    }
    if (incomplete) {
      steps.refresh(c, agentId);
      s = c.state.sessions[key] ?? s;
    }
  },
  /** Nobody looks at it: only the newest runs stay. */
  trim(c: Context, agentId: string): void {
    const key = agentId;
    const found = c.state.sessions[key];
    if (!found) return;
    let s: Session = found;
    const old = inOrder(s.runs).slice(0, -page);
    if ((s.watchers > 0) || (old.length === 0)) {
      return;
    }
    for (const run of old) {
      s = keep(c, 'sessions', key, set(s, 'runs', omit(s.runs, run.id)));
    }
    for (const [id, held] of Object.entries(s.messages)) {
      if ((held.runId != null) && (s.runs[held.runId] == null)) {
        s = keep(c, 'sessions', key, set(s, 'messages', omit(s.messages, id)));
      }
    }
    s = keep(c, 'sessions', key, set(s, 'hasMore', true));
  },
};

const program: Program<State> = {
  initial: {
    sessions: {},
    memberships: {},
    git: {},
    connection: 'connecting',
    cursor: null,
    current: false,
    config: null,
    profile: null,
    chiefOfStaff: null,
    error: null,
    agents: {},
    projects: {},
    workspaces: {},
    bots: {},
    tasks: {},
    questions: {},
    processes: {},
  },
  after: 'cursor',
  actions: {
    open(c: Context, { agentId }: Extract<Action, { type: 'open' }>): void {
      const session = c.state.sessions[agentId] ?? empty(agentId);
      c.state = set(c.state, 'sessions', set(c.state.sessions, agentId, { ...session, watchers: (session.watchers + 1) }));
      if (!session.loaded || session.stale) {
        steps.load(c, agentId);
      }
    },
    close(c: Context, { agentId }: Extract<Action, { type: 'close' }>): void {
      const key = agentId;
      const found = c.state.sessions[key];
      if (!found) return;
      let s: Session = found;
      s = keep(c, 'sessions', key, set(s, 'watchers', (s.watchers > 0) ? (s.watchers - 1) : 0));
      steps.trim(c, agentId);
      s = c.state.sessions[key] ?? s;
    },
    loadOlder(c: Context, { agentId }: Extract<Action, { type: 'loadOlder' }>): void {
      const key = agentId;
      const found = c.state.sessions[key];
      if (!found) return;
      let s: Session = found;
      const oldest = inOrder(s.runs).at(0);
      if (s.hasMore && (oldest != null)) {
        start(c, 'older', [agentId, oldest.id]);
      }
    },
    send(c: Context, { agentId, id, text, mode }: Extract<Action, { type: 'send' }>): void {
      const key = agentId;
      const found = c.state.sessions[key];
      if (!found) return;
      let s: Session = found;
      const message: Message = { id, role: 'user', createdAt: c.now, content: [{ type: 'text', text }], metadata: {}, status: 'pending', delivery: 'queue', mode, runId: null };
      s = keep(c, 'sessions', key, set(s, 'messages', set(s.messages, id, { ...unknown(null), message, sending: { error: null } })));
      s = keep(c, 'sessions', key, set(s, 'mode', mode));
      start(c, 'post', [agentId, id, text, mode]);
    },
    sendAgain(c: Context, { agentId, id }: Extract<Action, { type: 'sendAgain' }>): void {
      const key = agentId;
      const found = c.state.sessions[key];
      if (!found) return;
      let s: Session = found;
      const held = s.messages[id];
      if ((held?.message?.role !== 'user') || (held.sending?.error == null)) {
        return;
      }
      const block = held.message.content.at(0);
      if (block?.type === 'text') {
        s = keep(c, 'sessions', key, set(s, 'messages', set(s.messages, id, { ...held, sending: { error: null } })));
        start(c, 'post', [agentId, id, block.text, held.message.mode]);
      }
    },
    discard(c: Context, { agentId, id }: Extract<Action, { type: 'discard' }>): void {
      const key = agentId;
      const found = c.state.sessions[key];
      if (!found) return;
      let s: Session = found;
      if (s.messages[id]?.sending?.error != null) {
        s = keep(c, 'sessions', key, set(s, 'messages', omit(s.messages, id)));
      }
    },
    type(c: Context, { agentId, draft }: Extract<Action, { type: 'type' }>): void {
      const key = agentId;
      const found = c.state.sessions[key];
      if (!found) return;
      let s: Session = found;
      s = keep(c, 'sessions', key, set(s, 'draft', { value: draft, updatedAt: c.now }));
      s = keep(c, 'sessions', key, set(s, 'typing', true));
      stop(c, 'pause', [agentId]);
      start(c, 'pause', [agentId]);
    },
    connected(c: Context, { at }: Extract<Action, { type: 'connected' }>): void {
      c.state = set(c.state, 'connection', 'live');
      if (c.state.cursor == null) {
        c.state = set(c.state, 'cursor', at);
        start(c, 'home', []);
      }
    },
    disconnected(c: Context, _: Extract<Action, { type: 'disconnected' }>): void {
      c.state = set(c.state, 'connection', 'offline');
    },
    draining(c: Context, _: Extract<Action, { type: 'draining' }>): void {
      c.state = set(c.state, 'connection', 'draining');
    },
    lost(c: Context, { at }: Extract<Action, { type: 'lost' }>): void {
      c.state = set(c.state, 'cursor', at);
      c.state = set(c.state, 'current', false);
      start(c, 'home', []);
      for (const [id, session] of Object.entries(c.state.sessions)) {
        if (session.watchers > 0) {
          steps.load(c, id);
        } else {
          c.state = set(c.state, 'sessions', set(c.state.sessions, id, { ...session, stale: true }));
        }
      }
    },
  },
  events: {
    'agent.created': [
      { resource: true, run: (c, e: AgentCreatedPayload) => put(c, resources.agents, e.agent) },
    ],
    'agent.updated': [
      { resource: true, run: (c, e: AgentUpdatedPayload) => update(c, resources.agents, e.agentId, e) },
      {
        table: 'sessions',
        key: (c, e: AgentUpdatedPayload) => e.agentId,
        run(c, e: AgentUpdatedPayload) {
          const key = e.agentId;
          const found = c.state.sessions[key];
          if (!found) return;
          let s: Session = found;
          if ((c.state.agents[s.id]?.status === 'idle') && Object.values(s.runs).some((r) => (r.status === 'running'))) {
            start(c, 'ended', [s.id]);
          }
        },
      },
    ],
    'agent.removed': [
      { resource: true, run: (c, e: AgentRemovedPayload) => remove(c, resources.agents, e.agentId) },
      {
        run(c, e: AgentRemovedPayload) {
          c.state = set(c.state, 'sessions', omit(c.state.sessions, e.agentId));
        },
      },
    ],
    'project.created': [
      { resource: true, run: (c, e: ProjectCreatedPayload) => put(c, resources.projects, e.project) },
    ],
    'project.updated': [
      { resource: true, run: (c, e: ProjectUpdatedPayload) => update(c, resources.projects, e.projectId, e) },
    ],
    'project.removed': [
      { resource: true, run: (c, e: ProjectRemovedPayload) => remove(c, resources.projects, e.projectId) },
    ],
    'workspace.created': [
      { resource: true, run: (c, e: WorkspaceCreatedPayload) => put(c, resources.workspaces, e.workspace) },
    ],
    'workspace.updated': [
      { resource: true, run: (c, e: WorkspaceUpdatedPayload) => update(c, resources.workspaces, e.workspaceId, e) },
    ],
    'workspace.removed': [
      { resource: true, run: (c, e: WorkspaceRemovedPayload) => remove(c, resources.workspaces, e.workspaceId) },
    ],
    'bot.created': [
      { resource: true, run: (c, e: BotCreatedPayload) => put(c, resources.bots, e.bot) },
    ],
    'bot.updated': [
      { resource: true, run: (c, e: BotUpdatedPayload) => update(c, resources.bots, e.botId, e) },
      {
        run(c, e: BotUpdatedPayload) {
          const name = c.state.bots[e.botId]?.name;
          if ((c.state.chiefOfStaff?.botId === e.botId) && (name != null)) {
            c.state = set(c.state, 'chiefOfStaff', { botId: e.botId, name });
          }
        },
      },
    ],
    'bot.removed': [
      { resource: true, run: (c, e: BotRemovedPayload) => remove(c, resources.bots, e.botId) },
    ],
    'task.created': [
      { resource: true, run: (c, e: TaskCreatedPayload) => put(c, resources.tasks, e.task) },
      {
        run(c, e: TaskCreatedPayload) {
          start(c, 'read tasks', [e.task.id]);
        },
      },
    ],
    'task.updated': [
      { resource: true, run: (c, e: TaskUpdatedPayload) => update(c, resources.tasks, e.taskId, e) },
    ],
    'task.deleted': [
      { resource: true, run: (c, e: TaskDeletedPayload) => remove(c, resources.tasks, e.taskId) },
      {
        run(c, e: TaskDeletedPayload) {
          c.state = set(c.state, 'memberships', omit(c.state.memberships, e.taskId));
        },
      },
    ],
    'question.created': [
      { resource: true, run: (c, e: QuestionCreatedPayload) => put(c, resources.questions, e.question) },
    ],
    'question.updated': [
      { resource: true, run: (c, e: QuestionUpdatedPayload) => update(c, resources.questions, e.questionId, e) },
    ],
    'process.started': [
      { resource: true, run: (c, e: ProcessStartedPayload) => put(c, resources.processes, e.process) },
    ],
    'process.updated': [
      { resource: true, run: (c, e: ProcessUpdatedPayload) => update(c, resources.processes, e.processId, e) },
    ],
    'process.exited': [
      { resource: true, run: (c, e: ProcessUpdatedPayload) => update(c, resources.processes, e.processId, e) },
    ],
    'message.created': [
      {
        table: 'sessions',
        key: (c, e: MessageCreatedPayload) => e.agentId,
        run(c, e: MessageCreatedPayload) {
          const key = e.agentId;
          const found = c.state.sessions[key];
          if (!found) return;
          let s: Session = found;
          const held = s.messages[e.message.id] ?? unknown(null);
          if (e.message.role !== 'agent') {
            if ((held.message == null) || (held.sending != null)) {
              steps.take(c, s.id, e.message, e.runId);
              s = c.state.sessions[key] ?? s;
            }
            return;
          }
          if (held.message != null) {
            return;
          }
          if ((held.status === 'live') && (held.dirtySince != null)) {
            s = keep(c, 'sessions', key, set(s, 'messages', set(s.messages, e.message.id, { ...held, message: e.message, runId: e.runId })));
            return;
          }
          s = keep(c, 'sessions', key, set(s, 'messages', set(s.messages, e.message.id, { ...unknown(e.runId), message: e.message, applied: 0 })));
        },
      },
    ],
    'message.updated': [
      {
        table: 'sessions',
        key: (c, e: MessageUpdatedPayload) => e.agentId,
        run(c, e: MessageUpdatedPayload) {
          const key = e.agentId;
          const found = c.state.sessions[key];
          if (!found) return;
          let s: Session = found;
          const held = s.messages[e.message.id] ?? unknown(e.runId);
          if (e.message.role !== 'agent') {
            steps.take(c, s.id, e.message, e.runId);
            s = c.state.sessions[key] ?? s;
          } else if (held.status === 'settled') {
            s = keep(c, 'sessions', key, set(s, 'messages', set(s.messages, e.message.id, received(e.message, e.runId, true))));
          } else if (held.status === 'live') {
            s = keep(c, 'sessions', key, set(s, 'messages', set(s.messages, e.message.id, whole({ ...held, runId: e.runId }, e.message, (e.seq ?? null), c.now))));
          }
        },
      },
    ],
    'message.partial': [
      {
        table: 'sessions',
        key: (c, e: MessagePartialPayload) => e.agentId,
        run(c, e: MessagePartialPayload) {
          const key = e.agentId;
          const found = c.state.sessions[key];
          if (!found) return;
          let s: Session = found;
          const held = s.messages[e.message.id] ?? unknown(e.runId);
          if ((e.message.role !== 'agent') || (held.status !== 'live')) {
            return;
          }
          if (((held.applied == null) || (e.seq > held.applied)) || ((held.dirtySince != null) && (e.seq >= held.applied))) {
            s = keep(c, 'sessions', key, set(s, 'messages', set(s.messages, e.message.id, whole({ ...held, runId: e.runId }, e.message, e.seq, c.now))));
          }
        },
      },
    ],
    'message.delta': [
      {
        table: 'sessions',
        key: (c, e: MessageDeltaPayload) => e.agentId,
        run(c, e: MessageDeltaPayload) {
          const key = e.agentId;
          const found = c.state.sessions[key];
          if (!found) return;
          let s: Session = found;
          const held = s.messages[e.messageId] ?? unknown(e.runId);
          if (held.status !== 'live') {
            return;
          }
          const next = append(held, e, c.now);
          s = keep(c, 'sessions', key, set(s, 'messages', set(s.messages, e.messageId, next)));
          if ((held.dirtySince == null) && (next.dirtySince != null)) {
            start(c, 'missing', [e.agentId, e.messageId]);
          }
        },
      },
    ],
    'message.deleted': [
      {
        table: 'sessions',
        key: (c, e: MessageDeletedPayload) => e.agentId,
        run(c, e: MessageDeletedPayload) {
          const key = e.agentId;
          const found = c.state.sessions[key];
          if (!found) return;
          let s: Session = found;
          s = keep(c, 'sessions', key, set(s, 'messages', set(s.messages, e.messageId, { ...unknown(e.runId), status: 'deleted' })));
        },
      },
    ],
    'run.started': [
      {
        table: 'sessions',
        key: (c, e: RunStartedPayload) => e.agentId,
        run(c, e: RunStartedPayload) {
          const key = e.agentId;
          const found = c.state.sessions[key];
          if (!found) return;
          let s: Session = found;
          steps.accept(c, s.id, e.acceptedMessageIds, e.run.id);
          s = c.state.sessions[key] ?? s;
          steps.run(c, s.id, e.run);
          s = c.state.sessions[key] ?? s;
        },
      },
    ],
    'run.boundary': [
      {
        table: 'sessions',
        key: (c, e: RunBoundaryPayload) => e.agentId,
        run(c, e: RunBoundaryPayload) {
          const key = e.agentId;
          const found = c.state.sessions[key];
          if (!found) return;
          let s: Session = found;
          steps.run(c, s.id, e.finishedRun);
          s = c.state.sessions[key] ?? s;
          steps.accept(c, s.id, e.acceptedMessageIds, e.startedRun.id);
          s = c.state.sessions[key] ?? s;
          steps.run(c, s.id, e.startedRun);
          s = c.state.sessions[key] ?? s;
        },
      },
    ],
    'run.finished': [
      {
        table: 'sessions',
        key: (c, e: RunFinishedPayload) => e.agentId,
        run(c, e: RunFinishedPayload) {
          const key = e.agentId;
          const found = c.state.sessions[key];
          if (!found) return;
          let s: Session = found;
          steps.run(c, s.id, e.run);
          s = c.state.sessions[key] ?? s;
          steps.trim(c, s.id);
          s = c.state.sessions[key] ?? s;
        },
      },
    ],
    'agent.context.updated': [
      {
        table: 'sessions',
        key: (c, e: AgentContextUpdatedPayload) => e.agentId,
        run(c, e: AgentContextUpdatedPayload) {
          const key = e.agentId;
          const found = c.state.sessions[key];
          if (!found) return;
          let s: Session = found;
          s = keep(c, 'sessions', key, set(s, 'context', e.context));
        },
      },
    ],
    'agent.slash_commands.updated': [
      {
        table: 'sessions',
        key: (c, e: AgentSlashCommandsUpdatedPayload) => e.agentId,
        run(c, e: AgentSlashCommandsUpdatedPayload) {
          const key = e.agentId;
          const found = c.state.sessions[key];
          if (!found) return;
          let s: Session = found;
          s = keep(c, 'sessions', key, set(s, 'slashCommands', e.slashCommands));
        },
      },
    ],
    'agent.draft.updated': [
      {
        table: 'sessions',
        key: (c, e: AgentDraftUpdatedPayload) => e.agentId,
        run(c, e: AgentDraftUpdatedPayload) {
          const key = e.agentId;
          const found = c.state.sessions[key];
          if (!found) return;
          let s: Session = found;
          if (!s.typing) {
            s = keep(c, 'sessions', key, set(s, 'draft', e.draft));
          }
        },
      },
    ],
    'task.joined': [
      {
        run(c, e: TaskMembershipPayload) {
          c.state = set(c.state, 'memberships', set(c.state.memberships, e.membership.taskId, e.membership));
          repeat(c, 'read tasks', [e.membership.taskId]);
          if (c.state.tasks[e.membership.taskId] == null) {
            start(c, 'read tasks', [e.membership.taskId]);
          }
        },
      },
    ],
    'task.reordered': [
      {
        run(c, e: TaskMembershipPayload) {
          c.state = set(c.state, 'memberships', set(c.state.memberships, e.membership.taskId, e.membership));
          repeat(c, 'read tasks', [e.membership.taskId]);
          if (c.state.tasks[e.membership.taskId] == null) {
            start(c, 'read tasks', [e.membership.taskId]);
          }
        },
      },
    ],
    'task.membership.updated': [
      {
        run(c, e: TaskMembershipPayload) {
          c.state = set(c.state, 'memberships', set(c.state.memberships, e.membership.taskId, e.membership));
          repeat(c, 'read tasks', [e.membership.taskId]);
          if (c.state.tasks[e.membership.taskId] == null) {
            start(c, 'read tasks', [e.membership.taskId]);
          }
        },
      },
    ],
    'task.left': [
      {
        run(c, e: TaskMembershipPayload) {
          repeat(c, 'read tasks', [e.membership.taskId]);
          c.state = set(c.state, 'memberships', omit(c.state.memberships, e.membership.taskId));
        },
      },
    ],
    'git.updated': [
      {
        run(c, e: GitUpdatedPayload) {
          const held = c.state.git[e.workspaceId];
          if ((held == null) || (held.scannedAt < e.git.scannedAt)) {
            c.state = set(c.state, 'git', set(c.state.git, e.workspaceId, e.git));
          }
        },
      },
    ],
    'config.updated': [
      {
        run(c, e: ConfigUpdatedPayload) {
          start(c, 'settings', []);
        },
      },
    ],
    'profile.updated': [
      {
        run(c, e: ProfileUpdatedPayload) {
          start(c, 'person', []);
        },
      },
    ],
    'daemon.draining': [
      {
        run(c, e: DaemonDrainingPayload) {
          c.state = set(c.state, 'connection', 'draining');
        },
      },
    ],
  },
  work: {
    overview: {
      kind: 'read',
      puts: ['agents', 'processes'],
      request: (agentId: string) => getAgentBootstrap({ agentId }),
      replay: { table: 'sessions', key: (agentId: string) => agentId },
      done(c: Context, r: AgentBootstrapResponse & { cursor: string }, agentId: string): void {
        const key = agentId;
        const found = c.state.sessions[key];
        if (!found) return;
        let s: Session = found;
        put(c, resources.agents, r.agent satisfies Agent);
        for (const agent of (r.subagents ?? [])) {
          put(c, resources.agents, agent satisfies Agent);
        }
        for (const process of (r.processes ?? [])) {
          put(c, resources.processes, process satisfies BackgroundProcess);
        }
        if ((r.subagents == null) || (r.processes == null)) {
          start(c, 'activity', [agentId]);
        }
        s = keep(c, 'sessions', key, set(s, 'context', r.context));
        s = keep(c, 'sessions', key, set(s, 'mode', r.mode));
        s = keep(c, 'sessions', key, set(s, 'slashCommands', r.slashCommands));
        if (!s.typing) {
          s = keep(c, 'sessions', key, set(s, 'draft', r.draft));
        }
        const waiting = r.pending.map((m) => m.id);
        for (const [id, held] of Object.entries(s.messages)) {
          if ((((held.message?.role === 'user') && (held.runId == null)) && (held.sending == null)) && !waiting.includes(id)) {
            s = keep(c, 'sessions', key, set(s, 'messages', omit(s.messages, id)));
          }
        }
        for (const message of r.pending) {
          if (s.messages[message.id]?.runId == null) {
            s = keep(c, 'sessions', key, set(s, 'messages', set(s.messages, message.id, received(message, null, false))));
          }
        }
      },
      failed(c: Context, error: Problem, agentId: string): void {
        const key = agentId;
        const found = c.state.sessions[key];
        if (!found) return;
        let s: Session = found;
        s = keep(c, 'sessions', key, set(s, 'error', error.message));
        s = keep(c, 'sessions', key, set(s, 'stale', true));
      },
    },
    history: {
      kind: 'read',
      puts: [],
      request: (agentId: string) => getMessages({ agentId, limit: page }),
      replay: { table: 'sessions', key: (agentId: string) => agentId },
      done(c: Context, r: MessageHistoryResponse & { cursor: string }, agentId: string): void {
        const key = agentId;
        const found = c.state.sessions[key];
        if (!found) return;
        let s: Session = found;
        const before = s.messages;
        s = keep(c, 'sessions', key, set(s, 'runs', {}));
        s = keep(c, 'sessions', key, set(s, 'messages', {}));
        for (const run of r.runs) {
          s = keep(c, 'sessions', key, set(s, 'runs', set(s.runs, run.id, without(run, 'messages'))));
          for (const message of run.messages) {
            s = keep(c, 'sessions', key, set(s, 'messages', set(s.messages, message.id, received(message, run.id, (run.status !== 'running')))));
          }
        }
        for (const [id, held] of Object.entries(before)) {
          if ((s.messages[id] == null) && ((held.status === 'deleted') || ((held.runId == null) && (held.message != null)))) {
            s = keep(c, 'sessions', key, set(s, 'messages', set(s.messages, id, held)));
          }
        }
        s = keep(c, 'sessions', key, set(s, 'hasMore', r.hasMore));
        s = keep(c, 'sessions', key, set(s, 'loaded', true));
        s = keep(c, 'sessions', key, set(s, 'error', null));
      },
      failed(c: Context, error: Problem, agentId: string): void {
        const key = agentId;
        const found = c.state.sessions[key];
        if (!found) return;
        let s: Session = found;
        s = keep(c, 'sessions', key, set(s, 'error', error.message));
        s = keep(c, 'sessions', key, set(s, 'stale', true));
      },
    },
    older: {
      kind: 'read',
      puts: [],
      request: (agentId: string, runId: string) => getMessages({ agentId, before: runId, limit: page }),
      replay: { table: 'sessions', key: (agentId: string, runId: string) => agentId },
      done(c: Context, r: MessageHistoryResponse & { cursor: string }, agentId: string, runId: string): void {
        const key = agentId;
        const found = c.state.sessions[key];
        if (!found) return;
        let s: Session = found;
        if (inOrder(s.runs).at(0)?.id !== runId) {
          return;
        }
        for (const run of r.runs) {
          s = keep(c, 'sessions', key, set(s, 'runs', set(s.runs, run.id, without(run, 'messages'))));
          for (const message of run.messages) {
            s = keep(c, 'sessions', key, set(s, 'messages', set(s.messages, message.id, received(message, run.id, (run.status !== 'running')))));
          }
        }
        s = keep(c, 'sessions', key, set(s, 'hasMore', r.hasMore));
      },
    },
    activity: {
      kind: 'read',
      puts: ['agents', 'processes'],
      request: (agentId: string) => getAgentActivity({ agentId }),
      done(c: Context, r: AgentActivityResponse, agentId: string): void {
        for (const agent of r.subagents) {
          put(c, resources.agents, agent satisfies Agent);
        }
        for (const process of r.processes) {
          put(c, resources.processes, process satisfies BackgroundProcess);
        }
      },
    },
    question: {
      kind: 'read',
      puts: ['questions'],
      request: (agentId: string) => getPendingQuestion({ agentId }),
      done(c: Context, r: PendingQuestionResponse, agentId: string): void {
        if (r.question != null) {
          put(c, resources.questions, r.question satisfies Question);
        }
      },
    },
    missing: {
      kind: 'timer',
      puts: [],
      ms: (agentId: string, messageId: string) => grace,
      done(c: Context, _: undefined, agentId: string, messageId: string): void {
        const key = agentId;
        const found = c.state.sessions[key];
        if (!found) return;
        let s: Session = found;
        const held = s.messages[messageId];
        if ((held?.status === 'live') && (held.dirtySince != null)) {
          steps.refresh(c, agentId);
          s = c.state.sessions[key] ?? s;
        }
      },
    },
    ended: {
      kind: 'timer',
      puts: [],
      ms: (agentId: string) => 1000,
      done(c: Context, _: undefined, agentId: string): void {
        const key = agentId;
        const found = c.state.sessions[key];
        if (!found) return;
        let s: Session = found;
        if ((c.state.agents[agentId]?.status === 'idle') && Object.values(s.runs).some((r) => (r.status === 'running'))) {
          steps.refresh(c, agentId);
          s = c.state.sessions[key] ?? s;
        }
      },
    },
    post: {
      kind: 'write',
      puts: [],
      request: (agentId: string, id: string, text: string, mode: MessageMode) => sendMessage({ agentId, id, text, mode, delivery: 'queue' }),
      lane: (agentId: string, id: string, text: string, mode: MessageMode) => agentId,
      done(c: Context, r: SendMessageResponse, agentId: string, id: string, text: string, mode: MessageMode): void {
        const key = agentId;
        const found = c.state.sessions[key];
        if (!found) return;
        let s: Session = found;
        if (s.messages[id]?.sending == null) {
          return;
        }
        steps.take(c, agentId, r.message, r.message.runId);
        s = c.state.sessions[key] ?? s;
        if ((c.state.cursor != null) && (c.state.cursor >= r.cursor)) {
          start(c, 'overview', [agentId]);
        }
      },
      failed(c: Context, error: Problem, agentId: string, id: string, text: string, mode: MessageMode): void {
        const key = agentId;
        const found = c.state.sessions[key];
        if (!found) return;
        let s: Session = found;
        const held = s.messages[id];
        if (held?.sending != null) {
          s = keep(c, 'sessions', key, set(s, 'messages', set(s.messages, id, { ...held, sending: { error: error.message } })));
        }
      },
    },
    pause: {
      kind: 'timer',
      puts: [],
      ms: (agentId: string) => 300,
      done(c: Context, _: undefined, agentId: string): void {
        const key = agentId;
        const found = c.state.sessions[key];
        if (!found) return;
        let s: Session = found;
        start(c, 'save', [agentId, s.draft]);
      },
    },
    save: {
      kind: 'write',
      puts: [],
      request: (agentId: string, draft: AgentDraftSnapshot) => saveAgentDraft({ agentId, draft: draft.value, updatedAt: (draft.updatedAt ?? 0) }),
      lane: (agentId: string, draft: AgentDraftSnapshot) => agentId,
      done(c: Context, r: AgentDraftResponse, agentId: string, draft: AgentDraftSnapshot): void {
        const key = agentId;
        const found = c.state.sessions[key];
        if (!found) return;
        let s: Session = found;
        if (s.draft.updatedAt === draft.updatedAt) {
          s = keep(c, 'sessions', key, set(s, 'typing', false));
          s = keep(c, 'sessions', key, set(s, 'draft', r.draft));
        }
      },
      failed(c: Context, error: Problem, agentId: string, draft: AgentDraftSnapshot): void {
        const key = agentId;
        const found = c.state.sessions[key];
        if (!found) return;
        let s: Session = found;
        s = keep(c, 'sessions', key, set(s, 'error', error.message));
      },
    },
    home: {
      kind: 'read',
      puts: ['agents', 'projects', 'workspaces', 'bots', 'tasks'],
      request: () => getDesktopBootstrap({  }),
      replay: 'top',
      done(c: Context, r: DesktopBootstrapResponse & { cursor: string }): void {
        const before = c.state.agents;
        reset(c, resources.agents, (r.archivedAgents ?? []) satisfies Agent[]);
        reset(c, resources.projects, r.projects satisfies Project[]);
        reset(c, resources.workspaces, r.workspaces satisfies Workspace[]);
        reset(c, resources.bots, (r.bots ?? []) satisfies Bot[]);
        reset(c, resources.tasks, (r.tasks ?? []) satisfies Task[]);
        for (const [id, session] of Object.entries(c.state.sessions)) {
          const agent = before[id];
          if ((c.state.agents[id] == null) && (agent != null)) {
            put(c, resources.agents, agent satisfies Agent);
            start(c, 'read agents', [id]);
          }
        }
        c.state = set(c.state, 'memberships', {});
        for (const membership of (r.taskMemberships ?? [])) {
          c.state = set(c.state, 'memberships', set(c.state.memberships, membership.taskId, membership));
        }
        c.state = set(c.state, 'config', r.config);
        c.state = set(c.state, 'profile', r.profile);
        c.state = set(c.state, 'chiefOfStaff', r.chiefOfStaff ?? null);
        c.state = set(c.state, 'current', true);
        c.state = set(c.state, 'error', null);
      },
      failed(c: Context, reason: Problem): void {
        c.state = set(c.state, 'error', reason.message);
      },
    },
    settings: {
      kind: 'read',
      puts: [],
      request: () => getConfig({  }),
      done(c: Context, r: ConfigResponse): void {
        c.state = set(c.state, 'config', r.config);
      },
    },
    person: {
      kind: 'read',
      puts: [],
      request: () => getProfile({  }),
      done(c: Context, r: ProfileResponse): void {
        c.state = set(c.state, 'profile', r.profile);
      },
    },
    'read agents': {
      kind: 'read',
      puts: ['agents'],
      request: (id: string) => getAgent({ agentId: id }),
      done(c: Context, r: AgentResponse): void {
        put(c, resources.agents, r.agent);
      },
    },
    'read projects': {
      kind: 'read',
      puts: ['projects', 'agents'],
      request: (id: string) => getProject({ projectId: id }),
      done(c: Context, r: ProjectResponse): void {
        put(c, resources.projects, r.project);
      },
    },
    'read workspaces': {
      kind: 'read',
      puts: ['workspaces', 'agents'],
      request: (id: string) => getWorkspace({ workspaceId: id }),
      done(c: Context, r: WorkspaceResponse): void {
        put(c, resources.workspaces, r.workspace);
      },
    },
    'read bots': {
      kind: 'read',
      puts: ['bots', 'agents'],
      request: (id: string) => getBot({ botId: id }),
      done(c: Context, r: BotResponse): void {
        put(c, resources.bots, r.bot);
      },
    },
    'read tasks': {
      kind: 'read',
      puts: ['tasks', 'agents'],
      request: (id: string) => getTask({ taskId: id }),
      done(c: Context, r: TaskResponse): void {
        put(c, resources.tasks, r.task);
        if (r.membership == null) {
          c.state = set(c.state, 'memberships', omit(c.state.memberships, r.task.id));
        } else {
          c.state = set(c.state, 'memberships', set(c.state.memberships, r.task.id, r.membership));
        }
      },
    },
  } satisfies Record<keyof Work, WorkOf<State>>,
};

export type Input = InputOf<Action>;
export type Snapshot = SnapshotOf<State>;
export const initial: Snapshot = { state: program.initial, running: {} };
/** The next state, and what to do: read, write or wait. */
export const reduce = (before: Snapshot, input: Input, now: number) => reduceWith(program, before, input, now);
