export type Role = 'owner' | 'admin' | 'agent';
export interface User { id: string; email: string; name: string; role: Role; }

export interface AiConfig {
  providerId: string | null;
  model: string;
  temperature: number;
  maxOutputTokens: number;
  contextLimit: number;
  timeoutMs: number;
  keyId: string | null;
}
export interface BotInstructions {
  role: string; scope: string; rules: string; tone: string; language: 'auto' | 'vi' | 'en';
  forbiddenTopics: string; missingInfoRule: string; handoffRule: string;
}
export interface QuickReply { id: string; label: string; reply: string; url: string; }
export interface ContactChannel {
  id: string; type: 'zalo' | 'messenger' | 'whatsapp' | 'hotline' | 'email' | 'custom';
  label: string; href: string; enabled: boolean; icon: string; iconUrl?: string;
}
export type ContactWidgetMode = 'multi_channel' | 'ai_chat' | 'contact_only';
export type ContactActionType = 'ai_chat' | 'external_url' | 'messenger' | 'zalo' | 'whatsapp' | 'phone' | 'email' | 'custom_url' | 'deep_link';
export interface ContactAction { type: ContactActionType; url: string; openInNewTab: boolean; }
export interface ContactIconConfig { source: 'builtin' | 'upload' | 'url'; icon: string; assetId: string | null; url: string; fit: 'contain' | 'cover'; size: number | null; padding: number | null; mode: 'with_background' | 'full_image' | 'transparent'; colorMode: 'original' | 'monochrome'; }
export interface ContactStyleOverrides { backgroundColor?: string; hoverBackgroundColor?: string; textColor?: string; iconColor?: string; fontSize?: number; fontWeight?: number; buttonSize?: number; borderRadius?: number; labelPaddingX?: number; shadow?: 'none' | 'soft' | 'medium' | 'strong'; hoverEffect?: 'expand' | 'lift' | 'none'; }
export interface ContactWidgetChannel {
  id: string; name: string; label: string; enabled: boolean; action: ContactAction; icon: ContactIconConfig;
  style: ContactStyleOverrides; visibility: { desktop: boolean; mobile: boolean };
}
export interface ContactLauncherConfig {
  icon: string; iconAssetId: string | null; openIcon: string; openAssetId: string | null;
  imageMode: 'icon_with_background' | 'full_image' | 'transparent'; iconSize: number; iconAlign: 'center' | 'left' | 'right';
  backgroundColor: string; backgroundOpacity: number; hoverBackgroundColor: string; iconColor: string;
  width: number; height: number; borderRadius: number; borderWidth: number; borderColor: string;
  shadow: 'none' | 'soft' | 'medium' | 'strong'; hoverEffect: 'scale' | 'lift' | 'none'; hoverScale: number;
  clickAnimation: boolean; openEffect: 'scale' | 'fade' | 'none'; changeIconOnOpen: boolean; autoCollapse: boolean; autoCollapseDelayMs: number; zIndex: number;
  cornerDesktop: 'left' | 'right'; offsetDesktopX: number; offsetDesktopY: number; cornerMobile: 'left' | 'right'; offsetMobileX: number; offsetMobileY: number;
}
export interface ContactChannelDefaults {
  buttonSize: number; borderRadius: number; fontSize: number; fontWeight: number; textColor: string; backgroundColor: string; hoverBackgroundColor: string; iconColor: string;
  logoSize: number; logoPadding: number; labelPaddingX: number; shadow: 'none' | 'soft' | 'medium' | 'strong'; hoverEffect: 'expand' | 'lift' | 'none'; gap: number;
}
export interface ContactWidgetConfig {
  mode: ContactWidgetMode; launcher: ContactLauncherConfig; channelDefaults: ContactChannelDefaults;
  animation: { enabled: boolean; durationMs: number; easing: string; }; mobile: { labelMode: 'icon_only'; };
  channels: ContactWidgetChannel[];
}
export interface BusinessHours { enabled: boolean; timezone: string; days: number[]; start: string; end: string; }
export interface BotConversationConfig {
  welcomeMessage: string; suggestedQuestions: string[]; quickReplies: QuickReply[];
  fallbackMessage: string; offlineMessage: string; showSources: boolean; businessHours: BusinessHours;
}
export interface BotAppearance {
  title: string; subtitle: string; theme: 'light' | 'dark';
  primaryColor: string; backgroundColor: string; textColor: string;
  font: 'inter' | 'system' | 'serif'; borderRadius: number; width: number; height: number;
  position: 'left' | 'right'; offsetX: number; offsetY: number; placeholder: string;
  showBranding: boolean; assets: { logo: string | null; avatar: string | null; launcher: string | null };
  contactChannels: ContactChannel[];
  contactWidget: ContactWidgetConfig;
  displayRules: { devices: string[]; urlMode: 'all' | 'include' | 'exclude'; urls: string[]; autoOpenSeconds: number; onlyBusinessHours: boolean; };
}
export interface BotConfig { ai: AiConfig; instructions: BotInstructions; conversation: BotConversationConfig; appearance: BotAppearance; leadCapture: LeadCaptureConfig; }
export type LeadFieldType = 'text' | 'phone' | 'email' | 'textarea' | 'select' | 'radio' | 'checkbox' | 'date' | 'number';
export interface LeadFieldOption { id: string; label: string; }
export interface LeadField {
  id: string; type: LeadFieldType; label: string; placeholder: string; required: boolean; helpText: string;
  enabled: boolean; options: LeadFieldOption[];
}
export interface LeadPrivacyConfig {
  controllerName: string; privacyPolicyUrl: string; contactName: string; contactEmail: string; contactPhone: string; retentionDays: number;
}
export interface LeadConsentConfig { title: string; text: string; checkboxLabel: string; }
export interface LeadCaptureConfig {
  enabled: boolean; buttonText: string; title: string; description: string; submitText: string; successMessage: string;
  fields: LeadField[]; consentApproved: boolean; privacy: LeadPrivacyConfig; consent: LeadConsentConfig;
}
export interface LeadEmailSettings {
  hasApiKey: boolean; apiKeyLast4: string | null; senderName: string; senderEmail: string; recipientEmails: string[];
  ccEmails: string[]; bccEmails: string[]; subjectTemplate: string; templateHtml: string; configured: boolean;
  lastTestStatus: 'never' | 'success' | 'failed'; lastTestAt: string | null; lastTestMessage: string | null; updatedAt: string | null;
}
export interface LeadConsentVersion {
  id: number; version: number; configHash: string; title: string; checkboxLabel: string; text: string;
  controllerName: string; privacyPolicyUrl: string; contactName: string; contactEmail: string; contactPhone: string;
  retentionDays: number; fields: { id: string; type: LeadFieldType; label: string; required: boolean; options: LeadFieldOption[] }[];
  createdAt: string; createdByName: string; active: boolean; leadCount: number;
}
export interface LeadFieldSnapshot { id: string; type: LeadFieldType; label: string; value: string | string[]; displayValue: string; }
export interface LeadRecord {
  id: string; leadCode: string; botId: string; botName: string; status: 'new' | 'contacted' | 'in_progress' | 'completed';
  statusLabel?: string; note?: string; emailStatus: 'pending' | 'sent' | 'failed'; emailAttempts: number;
  emailLastAttemptAt: string | null; emailSentAt: string | null; emailLastError: string; emailNextAttemptAt: string | null;
  consentVersion: number; consentAccepted: boolean; consentAcceptedAt: string; retentionDays: number;
  createdAt: string; updatedAt: string; expiresAt: string; fields: LeadFieldSnapshot[];
  permissions: { write: boolean; manage: boolean };
  consentVersionId?: number | null; consentTitle?: string; consentText?: string; consentCheckboxLabel?: string;
  controllerName?: string; resendMessageId?: string | null;
}

export interface DomainInfo { origin: string; lastConnectedAt?: string | null; lastCheckedAt?: string | null; createdAt?: string; status?: string; installed?: boolean; }
export interface KnowledgeSummary {
  status: 'not_started' | 'indexing' | 'ready' | 'partial' | 'failed' | 'pending';
  sourceCount: number; enabledCount: number; failedCount: number; chunkCount: number;
  activeGeneration: string | null; activeJob?: IndexingJob | null;
}
export interface BotSummary {
  id: string; widgetId: string; name: string; websiteUrl: string; status: 'draft' | 'active' | 'disabled' | 'archived';
  model: string; providerId: string | null; providerName: string; conversationCount: number;
  knowledge: KnowledgeSummary; publishedVersion: number; publishedAt: string | null;
  updatedAt: string; createdAt: string; archivedAt: string | null;
  appearance: { title: string; primaryColor: string; avatarUrl: string; };
}
export interface BotDetail extends BotSummary {
  monthlyBudgetUsd: number; monthlyRequestLimit: number; retentionDays: number;
  draftConfig: BotConfig; draftUpdatedAt: string; assetUrls: { logo: string; avatar: string; launcher: string };
  assetMeta: Record<string, AssetImageAnalysis>;
  draftKeyLast4: string | null; domains: DomainInfo[];
  accessLevel: 'editor' | 'viewer'; canManage: boolean; canEdit: boolean;
  embedCode?: string; model: string; providerName: string; providerId: string | null;
}
export interface AssetImageAnalysis {
  originalWidth: number; originalHeight: number; trimmedWidth: number; trimmedHeight: number; trimmed: boolean;
  width: number; height: number; dominantColor: string; averageColor: string; suggestedBackgroundColor: string;
  suggestedTextColor: string; contrastWithDominant: number; contrastText: number; hasTransparency: boolean;
  transparentRatio?: number; sourceHasTransparency?: boolean;
}
export interface Provider {
  id: string; name: string; type: ProviderType; baseUrl: string; defaultModel: string;
  hasKey: boolean; keyLast4: string | null; createdAt: string; updatedAt: string;
}
export type ProviderType = 'deepseek' | 'openai' | 'gemini' | 'anthropic' | 'custom';
export interface ProviderDefaults { label: string; baseUrl: string; model: string; }
export interface PricingRow {
  modelPattern: string; inputPerMillion: number; outputPerMillion: number;
  cachedInputPerMillion: number | null; offpeakInputPerMillion: number | null;
  offpeakCachedInputPerMillion: number | null; offpeakOutputPerMillion: number | null; updatedAt?: string;
}

export interface KnowledgeSource {
  id: string; botId: string; type: 'crawl' | 'urls' | 'sitemap' | 'file' | 'text' | 'faq';
  name: string; enabled: boolean; isOfficial: boolean; config: Record<string, any>;
  hasContent: boolean; status: 'pending' | 'processing' | 'ready' | 'failed' | 'disabled';
  lastError: string; lastWarning: string; lastIndexedAt: string | null; chunkCount: number;
  createdAt: string; updatedAt: string;
}
export interface IndexingJob {
  id: string; botId: string; type: string; status: 'queued' | 'running' | 'completed' | 'failed';
  sourceIds: string[]; progress: number; total: number; processed: number; error: string;
  createdBy: string | null; createdAt: string; startedAt: string | null; finishedAt: string | null;
}

export interface SourceMessage {
  id: string; sourceId?: string | null; sourceName?: string; title: string; url?: string;
  official?: boolean; snippet?: string; content?: string; score?: number;
}
export interface ConversationMessage {
  id: string; role: 'user' | 'assistant'; content: string; createdAt: string; parentMessageId?: string | null;
  sources: SourceMessage[]; inputTokens?: number | null; outputTokens?: number | null; latencyMs?: number | null;
  provider?: string | null; model?: string | null; reportedModel?: string | null; costUsd?: number | null; unanswered?: boolean;
  errorCode?: string | null; errorMessage?: string; feedback?: { rating: number; createdAt: string } | null;
  feedbackRating?: number | null;
  cacheHit?: boolean; cachedInputTokens?: number;
}
export interface ConversationSummary {
  id: string; botId: string; botName: string; status: 'open' | 'needs_support' | 'closed';
  startedAt: string; lastMessageAt: string; messageCount: number; rating: number | null;
  pageUrl: string; websiteUrl: string; preview: string; unansweredCount: number;
}
export interface ConversationDetail extends Omit<ConversationSummary, 'preview' | 'unansweredCount'> {
  messages: ConversationMessage[]; visitorId?: string;
  usage: { inputTokens: number; outputTokens: number; cachedInputTokens: number; cacheCreationInputTokens: number; costUsd: number; errors: number; answerCacheHits: number };
  events: { type: string; metadata: any; createdAt: string }[];
}
export interface BotAnswerCacheEntry {
  id: string; question: string; answerPreview: string; provider: string | null; model: string | null; reportedModel: string | null;
  inputTokens: number | null; outputTokens: number | null; costUsd: number | null;
  hitCount: number; savedInputTokens: number; savedOutputTokens: number; savedCostUsd: number;
  createdAt: string; lastHitAt: string | null; expiresAt: string;
}
export interface BotAnswerCacheOverview {
  answerCacheEnabled: boolean; ttlSeconds: number; maxEntries: number; promptCacheEnabled: boolean; scope: 'first_turn_only';
  summary: { activeEntries: number; totalEntries: number; expiredEntries: number; hits: number; savedInputTokens: number; savedOutputTokens: number; savedCostUsd: number; lastHitAt: string | null };
  promptCache: { cachedInputTokens: number; cacheCreationInputTokens: number; callsWithCachedInput: number };
  entries: BotAnswerCacheEntry[];
}
export interface Metrics {
  totalConversations: number; totalMessages: number; uniqueVisitors: number; avgResponseTimeMs: number | null;
  positiveFeedback: number; negativeFeedback: number; positiveRate: number | null; unanswered: number;
  contactClicks: number; inputTokens: number; outputTokens: number; estimatedCostUsd: number;
  apiErrors: number; providerCalls: number; unpricedCalls: number; needsSupport: number;
  widgetImpressions?: number; menuOpens?: number; aiChatOpens?: number; channelClicks?: number;
}
export interface ContactWidgetChannelMetric {
  channelId: string; channelName: string; label: string; botId: string; botName: string; actionType: string; icon: string;
  clicks: number; desktopClicks: number; mobileClicks: number; unknownClicks: number; clickRate: number | null; sharePercent: number;
}
export interface ContactWidgetAnalytics {
  impressions: number; menuOpens: number; channelClicks: number; aiChatOpens: number; aiConversations: number;
  channelClickRate: number | null; aiOpenRate: number | null;
  channels: ContactWidgetChannelMetric[];
  daily: { date: string; impressions: number; menuOpens: number; clicks: number; aiChatOpens: number }[];
  hourly: { hour: number; clicks: number }[];
  pages: { url: string; clicks: number }[];
  devices: { device: string; clicks: number }[];
}
export interface AnalyticsData {
  range: { from: string; to: string }; scope: string; metrics: Metrics;
  perBot: (Metrics & { botId: string; botName: string; status: string })[];
  timeseries: { date: string; conversations: number; messages: number; costUsd: number; errors: number }[];
  topQuestions: { question: string; count: number; lastAskedAt: string }[];
  unansweredQuestions: { question: string; count: number; latestAt: string; userMessageId: string; conversationId?: string }[];
  recentErrors: { id: string; botId: string; botName: string; conversationId: string; provider: string; model: string; code: string; message: string; createdAt: string }[];
  contactChannels: { label: string; count: number }[];
  contactWidget: ContactWidgetAnalytics;
  definitions: Record<string, string>;
}
export interface PlaygroundResult {
  ok: boolean; answer?: string; sources?: SourceMessage[]; latencyMs: number; provider?: string | null; providerName?: string | null;
  model?: string; inputTokens?: number | null; outputTokens?: number | null; costUsd?: number | null;
  messageId?: string | null; unanswered?: boolean; error?: { code: string; message: string; retryable?: boolean };
  label?: string;
}
