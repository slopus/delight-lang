// Generated from sync.delight. Do not edit.

import { feed, type Feed, type FeedAction, value } from '../library/feed.ts';
import { type Entry, opened, type Opened, type OpenedAction } from '../library/opened.ts';
import { put, refill, reset, resource, type Resource, table, type Table } from '../library/resources.ts';
import { assemble, begin, type Context as ContextOf, type Input as InputOf, reduce as reduceWith, type Request, set, type Snapshot as SnapshotOf, sorted } from '../library/runtime.ts';
import type { Held } from '../library/streamed.ts';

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
export type Timestamp = number;
export type AgentCompute = { type: 'none'; } | { type: 'pool'; poolId: string; label?: string; status?: ComputeStatus; } | { type: 'runner'; runnerId: string; label?: string; status?: ComputeStatus; };
export type ComputeStatus = 'online' | 'offline';
export type AgentEnforcedCompute = { type: 'pool'; poolId: string; } | { type: 'runner'; runnerId: string; };
export type Cuid2 = string;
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
export type ResourceVersion = string;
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
export type Effort = string;
export type PermissionMode = 'read_only' | 'workspace_write' | 'auto' | 'full_access';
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
export type ServiceTier = string;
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
export type UserId = string;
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
export interface DaemonDrainingPayload {
  daemonId: Cuid2;
  draining: true;
  drain?: DaemonDrain;
}
export interface ConfigResponse {
  config: DaemonConfig;
}
export interface ConfigUpdatedPayload {

}
export interface ProfileResponse {
  profile: Profile;
}
export type ProfileUpdatedPayload = { mutationId?: string; profile: Profile; } | { mutationId?: string; userId: Cuid2; };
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
export interface TaskMembershipPayload {
  membership: TaskMembership;
  mutationId?: MutationId;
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
export interface GitUpdatedPayload {
  workspaceId: Cuid2;
  git: GitState;
}
export interface AgentActivityResponse {
  subagents: Agent[];
  processes: BackgroundProcess[];
}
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
export interface AgentContextUsage {
  approximate: boolean;
  contextTokens: number;
  contextWindow: number | null;
  modelId: string | null;
  providerId: string;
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

export interface SessionsFields {
  context: AgentContextUsage | null;
  slashCommands: SlashCommand[];
  /** What the last message was sent with. */
  mode: MessageMode | null;
  draft: AgentDraftSnapshot;
}

export interface State extends Feed {
  chiefOfStaff: { botId: string; name: string; } | null;
  config: DaemonConfig | null;
  profile: Profile | null;
  /** The person's own place in each task. */
  memberships: Record<string, TaskMembership>;
  /** Git, by workspace. */
  git: Record<string, GitState>;
  agents: Record<string, Omit<Agent, 'subtasks'>>;
  projects: Record<string, Omit<Project, 'agents'>>;
  workspaces: Record<string, Omit<Workspace, 'agents'>>;
  bots: Record<string, Omit<Bot, 'agent'>>;
  tasks: Record<string, Omit<Task, 'agent'>>;
  questions: Record<string, Question>;
  processes: Record<string, BackgroundProcess>;
  sessions: Record<string, Entry<SessionsFields, Message, Run>>;
}

export type Action =
  | FeedAction
  | OpenedAction<'agentId'>
  | { type: 'send'; agentId: string; id: string; text: string; mode: MessageMode }
  | { type: 'type'; agentId: string; draft: AgentDraft | null };

type Context = ContextOf<State>;
interface Work {
  home: [];
  'read agents': [id: string];
  'read projects': [id: string];
  'read workspaces': [id: string];
  'read bots': [id: string];
  'read tasks': [id: string];
  activity: [agentId: string];
  history: [agentId: string, before?: string];
  overview: [agentId: string];
  question: [agentId: string];
}
const start = <K extends keyof Work>(c: Context, name: K, args: Work[K]) => begin(c, name, args);

const getDesktopBootstrap = (a: {  }): Request => ({ method: 'GET', path: `/v0/bootstrap/desktop`, query: {}, body: undefined });
const getConfig = (a: {  }): Request => ({ method: 'GET', path: `/v0/config`, query: {}, body: undefined });
const getProfile = (a: {  }): Request => ({ method: 'GET', path: `/v0/profile`, query: {}, body: undefined });
const getAgent = (a: { agentId: string; }): Request => ({ method: 'GET', path: `/v0/agents/${encodeURIComponent(a.agentId)}`, query: {}, body: undefined });
const getProject = (a: { projectId: string; }): Request => ({ method: 'GET', path: `/v0/projects/${encodeURIComponent(a.projectId)}`, query: {}, body: undefined });
const getWorkspace = (a: { workspaceId: string; }): Request => ({ method: 'GET', path: `/v0/workspaces/${encodeURIComponent(a.workspaceId)}`, query: {}, body: undefined });
const getBot = (a: { botId: string; }): Request => ({ method: 'GET', path: `/v0/bots/${encodeURIComponent(a.botId)}`, query: {}, body: undefined });
const getTask = (a: { taskId: string; }): Request => ({ method: 'GET', path: `/v0/tasks/${encodeURIComponent(a.taskId)}`, query: {}, body: undefined });
const getAgentActivity = (a: { agentId: string; }): Request => ({ method: 'GET', path: `/v0/agents/${encodeURIComponent(a.agentId)}/activity`, query: {}, body: undefined });
const getAgentBootstrap = (a: { agentId: string; }): Request => ({ method: 'GET', path: `/v0/agents/${encodeURIComponent(a.agentId)}/bootstrap`, query: {}, body: undefined });
const getPendingQuestion = (a: { agentId: string; }): Request => ({ method: 'GET', path: `/v0/agents/${encodeURIComponent(a.agentId)}/question`, query: {}, body: undefined });
const sendMessage = (a: { agentId: string; id?: Cuid2; text?: string; forward?: { channelId: string; messageId: string; }; clientMetadata?: ClientMetadata; deviceId?: string; content?: SendMessageBlock[]; quickReply?: unknown; delivery?: MessageDelivery; profile?: string | null; mode: MessageMode; }): Request => ({ method: 'POST', path: `/v0/agents/${encodeURIComponent(a.agentId)}/send`, query: {}, body: { id: a.id, text: a.text, forward: a.forward, clientMetadata: a.clientMetadata, deviceId: a.deviceId, content: a.content, quickReply: a.quickReply, delivery: a.delivery, profile: a.profile, mode: a.mode } });
const saveAgentDraft = (a: { agentId: string; draft: AgentDraft | null; updatedAt?: Timestamp; mutationId?: string; }): Request => ({ method: 'PUT', path: `/v0/agents/${encodeURIComponent(a.agentId)}/draft`, query: {}, body: { draft: a.draft, updatedAt: a.updatedAt, mutationId: a.mutationId } });
const getMessages = (a: { agentId: string; before?: Cuid2; after?: Cuid2; around?: Cuid2; limit?: number; omitToolData?: boolean; }): Request => ({ method: 'GET', path: `/v0/agents/${encodeURIComponent(a.agentId)}/messages`, query: { before: a.before, after: a.after, around: a.around, limit: a.limit, omitToolData: a.omitToolData }, body: undefined });

const resources = {
  agents: {
    table: 'agents',
    nested: [['subtasks', () => resources.agents!]],
    read: {
      request: (id) => getAgent({ agentId: id }),
      puts: ['agents'],
      value: (r: AgentResponse): Agent => r.agent,
    },
  },
  projects: {
    table: 'projects',
    nested: [['agents', () => resources.agents!]],
    read: {
      request: (id) => getProject({ projectId: id }),
      puts: ['projects', 'agents'],
      value: (r: ProjectResponse): Project => r.project,
    },
  },
  workspaces: {
    table: 'workspaces',
    nested: [['agents', () => resources.agents!]],
    read: {
      request: (id) => getWorkspace({ workspaceId: id }),
      puts: ['workspaces', 'agents'],
      value: (r: WorkspaceResponse): Workspace => r.workspace,
    },
  },
  bots: {
    table: 'bots',
    nested: [['agent', () => resources.agents!]],
    read: {
      request: (id) => getBot({ botId: id }),
      puts: ['bots', 'agents'],
      value: (r: BotResponse): Bot => r.bot,
    },
  },
  tasks: {
    table: 'tasks',
    nested: [['agent', () => resources.agents!]],
    keep: ['canArchive'],
    read: {
      request: (id) => getTask({ taskId: id }),
      puts: ['tasks', 'agents'],
      value: (r: TaskResponse): Task => r.task,
      beside: { table: 'memberships', of: (r: TaskResponse): TaskMembership | null | undefined => r.membership },
    },
  },
  questions: {
    table: 'questions',
    gap: (c, held: Question) => start(c, 'question', [held.agentId]),
  },
  processes: {
    table: 'processes',
    gap: (c, held: BackgroundProcess) => start(c, 'activity', [held.agentId]),
  },
} satisfies Record<string, Resource> as Record<'agents' | 'projects' | 'workspaces' | 'bots' | 'tasks' | 'questions' | 'processes', Resource>;

const tables = {
  memberships: { table: 'memberships', key: (value: TaskMembership) => value.taskId },
  git: { table: 'git', key: (value) => value.workspaceId },
} satisfies Record<string, Table>;

const sessions: Opened<State, SessionsFields, Message> = opened<State, SessionsFields, Message, Run>({
  table: 'sessions',
  key: 'agentId',
  of: resources.agents,
  removed: ['agent.removed'],
  changed: ['agent.updated'],
  fields: {
    context: null,
    slashCommands: [],
    mode: null,
    draft: { value: null, updatedAt: null },
  },
  from: [
    ['context', 'agent.context.updated', (e: AgentContextUpdatedPayload & { agentId: string }): AgentContextUsage | null => e.context],
    ['slashCommands', 'agent.slash_commands.updated', (e: AgentSlashCommandsUpdatedPayload & { agentId: string }): SlashCommand[] => e.slashCommands],
    ['draft', 'agent.draft.updated', (e: AgentDraftUpdatedPayload & { agentId: string }): AgentDraftSnapshot => e.draft],
  ],
  latest: {
    mode: (m) => m.role === 'user' ? m.mode : null,
  },
  reads: {
    overview: {
      request: (agentId) => getAgentBootstrap({ agentId }),
      puts: ['agents', 'processes'],
      replay: true,
      waiting: true,
      done(c, r: AgentBootstrapResponse, agentId) {
        put(c, resources.agents, r.agent);
        put(c, resources.agents, r.subagents);
        put(c, resources.processes, r.processes);
        sessions.fill(c, agentId, { context: r.context });
        sessions.fill(c, agentId, { mode: r.mode });
        sessions.fill(c, agentId, { slashCommands: r.slashCommands });
        sessions.fill(c, agentId, { draft: r.draft });
        sessions.waiting(c, agentId, r.pending);
        {
          if ((r.subagents == null) || (r.processes == null)) {
            start(c, 'activity', [agentId]);
          }
        }
      },
    },
    question: {
      request: (agentId) => getPendingQuestion({ agentId }),
      puts: ['questions'],
      replay: false,
      waiting: false,
      done(c, r: PendingQuestionResponse, agentId) {
        put(c, resources.questions, r.question);
      },
    },
  },
  pages: { name: 'history', request: (agentId, before) => getMessages({ agentId, before, limit: 100 }) },
  events: {
    started: ['run.started', (e: RunStartedPayload) => e],
    boundary: ['run.boundary', (e: RunBoundaryPayload) => e],
    finished: ['run.finished', (e: RunFinishedPayload) => e],
    created: ['message.created', (e: MessageCreatedPayload) => e],
    updated: ['message.updated', (e: MessageUpdatedPayload) => e],
    partial: ['message.partial', (e: MessagePartialPayload) => e],
    delta: ['message.delta', (e: MessageDeltaPayload) => e],
    deleted: ['message.deleted', (e: MessageDeletedPayload) => e],
  },
  streams: (message) => message.role === 'agent',
  running: (run) => run.status === 'running',
  resting: (agent: Omit<Agent, 'subtasks'>) => agent.status === 'idle',
  accepted: { status: 'accepted' },
  sends: {
    action: 'send',
    name: 'post',
    args: ({ id, text, mode }: Extract<Action, { type: 'send' }>) => [id, text, mode],
    message: (now, id: string, text: string, mode: MessageMode): Message => ({ id, role: 'user', createdAt: now, content: [{ type: 'text', text }], metadata: {}, status: 'pending', delivery: 'queue', mode, runId: null }),
    request: (agentId, id: string, text: string, mode: MessageMode) => sendMessage({ agentId, id, text, mode, delivery: 'queue' }),
  },
  saved: {
    field: 'draft',
    action: 'type',
    typed: (now, { draft }: Extract<Action, { type: 'type' }>): AgentDraftSnapshot => ({ value: draft, updatedAt: now }),
    after: 300,
    name: 'save',
    request: (agentId, draft: AgentDraftSnapshot) => saveAgentDraft({ agentId, draft: draft.value, updatedAt: draft.updatedAt ?? 0 }),
    value: (r: AgentDraftResponse): AgentDraftSnapshot => r.draft,
  },
});

export const transcript = (state: State, agentId: string): Held<Message>[] => sessions.shown(state, agentId);

export function openQuestion(state: State, agentId: string): Question | null {
  const id = state.agents[agentId]?.pendingQuestionId;
  const question = id == null ? null : state.questions[id];
  return question?.status === 'pending' ? question : null;
}

export function agentsIn(state: State, workspaceId: string) {
  return Object.values(state.agents).filter((a) => (a.workspaceId === workspaceId) && (a.archivedAt == null));
}

export function subagentsOf(state: State, agentId: string) {
  return Object.values(state.agents).filter((a) => a.parentAgentId === agentId);
}

export function myTasks(state: State) {
  const mine = sorted(Object.values(state.memberships), (m) => m.orderKey);
  return mine.flatMap((m) => Object.values(state.tasks).filter((t) => t.id === m.taskId));
}

const program = assemble<State>(
  feed<State>('home', {
    request: () => getDesktopBootstrap({  }),
    puts: ['agents', 'projects', 'workspaces', 'bots', 'tasks'],
    draining: ['daemon.draining'],
    done(c, r: DesktopBootstrapResponse) {
      reset(c, resources.agents, r.archivedAgents ?? []);
      reset(c, resources.projects, r.projects ?? []);
      reset(c, resources.workspaces, r.workspaces ?? []);
      reset(c, resources.bots, r.bots ?? []);
      reset(c, resources.tasks, r.tasks ?? []);
      refill(c, tables.memberships, r.taskMemberships ?? []);
      c.state = set(c.state, 'config', r.config ?? null);
      c.state = set(c.state, 'profile', r.profile ?? null);
      c.state = set(c.state, 'chiefOfStaff', r.chiefOfStaff ?? null);
    },
  }),
  value<State>('config', { request: () => getConfig({  }), of: (r: ConfigResponse): DaemonConfig => r.config, on: ['config.updated'] }),
  value<State>('profile', { request: () => getProfile({  }), of: (r: ProfileResponse): Profile => r.profile, on: ['profile.updated'] }),
  resource<State>(resources.agents, {
    created: [
      ['agent.created', (e: AgentCreatedPayload): Agent => e.agent],
    ],
    updated: [
      ['agent.updated', (e: AgentUpdatedPayload): string => e.agentId],
    ],
    removed: [
      ['agent.removed', (e: AgentRemovedPayload): string => e.agentId],
    ],
  }),
  resource<State>(resources.projects, {
    created: [
      ['project.created', (e: ProjectCreatedPayload): Project => e.project],
    ],
    updated: [
      ['project.updated', (e: ProjectUpdatedPayload): string => e.projectId],
    ],
    removed: [
      ['project.removed', (e: ProjectRemovedPayload): string => e.projectId],
    ],
  }),
  resource<State>(resources.workspaces, {
    created: [
      ['workspace.created', (e: WorkspaceCreatedPayload): Workspace => e.workspace],
    ],
    updated: [
      ['workspace.updated', (e: WorkspaceUpdatedPayload): string => e.workspaceId],
    ],
    removed: [
      ['workspace.removed', (e: WorkspaceRemovedPayload): string => e.workspaceId],
    ],
  }),
  resource<State>(resources.bots, {
    created: [
      ['bot.created', (e: BotCreatedPayload): Bot => e.bot],
    ],
    updated: [
      ['bot.updated', (e: BotUpdatedPayload): string => e.botId],
    ],
    removed: [
      ['bot.removed', (e: BotRemovedPayload): string => e.botId],
    ],
  }),
  resource<State>(resources.tasks, {
    created: [
      ['task.created', (e: TaskCreatedPayload): Task => e.task],
    ],
    updated: [
      ['task.updated', (e: TaskUpdatedPayload): string => e.taskId],
    ],
    removed: [
      ['task.deleted', (e: TaskDeletedPayload): string => e.taskId],
    ],
  }),
  resource<State>(resources.questions, {
    created: [
      ['question.created', (e: QuestionCreatedPayload): Question => e.question],
    ],
    updated: [
      ['question.updated', (e: QuestionUpdatedPayload): string => e.questionId],
    ],
  }),
  resource<State>(resources.processes, {
    created: [
      ['process.started', (e: ProcessStartedPayload): BackgroundProcess => e.process],
    ],
    updated: [
      ['process.updated', (e: ProcessUpdatedPayload): string => e.processId],
      ['process.exited', (e: ProcessUpdatedPayload): string => e.processId],
    ],
  }),
  table<State>(tables.memberships, {
    updated: [
      ['task.joined', (e: TaskMembershipPayload): string => e.membership.taskId, (e: TaskMembershipPayload): TaskMembership => e.membership],
      ['task.reordered', (e: TaskMembershipPayload): string => e.membership.taskId, (e: TaskMembershipPayload): TaskMembership => e.membership],
      ['task.membership.updated', (e: TaskMembershipPayload): string => e.membership.taskId, (e: TaskMembershipPayload): TaskMembership => e.membership],
    ],
    removed: [
      ['task.left', (e: TaskMembershipPayload): string => e.membership.taskId],
      ['task.deleted', (e: TaskDeletedPayload): string => e.taskId],
    ],
    beside: 'tasks',
  }),
  table<State>(tables.git, {
    updated: [
      ['git.updated', (e: GitUpdatedPayload): string => e.workspaceId, (e: GitUpdatedPayload): GitState => e.git],
    ],
    removed: [
    ],
    newest: (value: GitState): number => value.scannedAt,
  }),
  sessions.part,
  {
    initial: {
      chiefOfStaff: null,
    },
    work: {
      activity: {
        kind: 'read',
        puts: ['agents', 'processes'],
        request: (agentId: string) => getAgentActivity({ agentId }),
        done(c: Context, r: AgentActivityResponse, agentId: string) {
          put(c, resources.agents, r.subagents);
          put(c, resources.processes, r.processes);
        },
      },
    },
    events: [
      ['bot.updated', {
        run(c, e: BotUpdatedPayload) {
          const name = c.state.bots[e.botId]?.name;
          if ((c.state.chiefOfStaff?.botId === e.botId) && (name != null)) {
            c.state = set(c.state, 'chiefOfStaff', { botId: e.botId, name });
          }
        },
      }],
    ],
  },
);

export type Input = InputOf<Action>;
export type Snapshot = SnapshotOf<State>;
export const initial: Snapshot = { state: program.initial, running: {} };
/** The next state, and what to do: read, write or wait. */
export const reduce = (before: Snapshot, input: Input, now: number) => reduceWith(program, before, input, now);
