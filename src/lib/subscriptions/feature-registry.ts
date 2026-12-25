// Keys are the existing feature_permissions JSONB contract. They identify
// capabilities, never routes to authorize or words to look for in features[].
type FeatureDefinition = {
  label: string;
  description: string;
  status: 'implemented' | 'reserved';
  sources: readonly string[];
};

export const packageFeatureRegistry = {
  shared_inbox: {
    label: 'Shared inbox',
    description: 'Team conversations, assignment and WhatsApp replies.',
    status: 'implemented',
    sources: [
      'src/app/(dashboard)/inbox/page.tsx',
      'src/app/api/whatsapp/send/route.ts',
    ],
  },
  broadcasts: {
    label: 'Broadcasts',
    description: 'Create, send and resume WhatsApp broadcasts.',
    status: 'implemented',
    sources: [
      'src/app/(dashboard)/broadcasts/new/page.tsx',
      'src/app/api/whatsapp/broadcast/route.ts',
      'src/app/api/v1/broadcasts/route.ts',
    ],
  },
  scheduled_campaigns: {
    label: 'Scheduled campaigns',
    description:
      'Broadcasts have a scheduled date field but no scheduled delivery worker.',
    status: 'reserved',
    sources: [
      'supabase/migrations/001_initial_schema.sql',
      'src/components/broadcasts/step4-schedule-send.tsx',
    ],
  },
  automations: {
    label: 'Automations',
    description: 'Trigger workflows and resume delayed steps.',
    status: 'implemented',
    sources: [
      'src/lib/automations/engine.ts',
      'src/app/api/automations/cron/route.ts',
    ],
  },
  flows: {
    label: 'Chatbot (Flows)',
    description: 'Build and run branching WhatsApp conversations.',
    status: 'implemented',
    sources: ['src/app/(dashboard)/flows/page.tsx', 'src/lib/flows/engine.ts'],
  },
  analytics: {
    label: 'Analytics',
    description: 'CRM dashboard metrics and pipeline analytics.',
    status: 'implemented',
    sources: [
      'src/app/(dashboard)/dashboard/page.tsx',
      'src/components/pipelines/pipeline-analytics.tsx',
    ],
  },
  advanced_reports: {
    label: 'Advanced reports',
    description:
      'Existing permission key without a separate advanced reporting module.',
    status: 'reserved',
    sources: [],
  },
  ai_assistant: {
    label: 'AI assistant',
    description:
      'Generate draft replies and test prompts in the AI playground.',
    status: 'implemented',
    sources: [
      'src/app/api/ai/draft/route.ts',
      'src/app/api/ai/playground/route.ts',
    ],
  },
  ai_auto_reply: {
    label: 'AI auto-reply',
    description: 'Generate automatic replies for incoming conversations.',
    status: 'implemented',
    sources: ['src/lib/ai/auto-reply.ts'],
  },
  knowledge_base: {
    label: 'AI knowledge base',
    description: 'Manage and index documents used for AI replies.',
    status: 'implemented',
    sources: [
      'src/app/api/ai/knowledge/route.ts',
      'src/app/api/ai/knowledge/reindex/route.ts',
    ],
  },
  public_api: {
    label: 'Public API',
    description: 'Use scoped workspace API keys with /api/v1.',
    status: 'implemented',
    sources: [
      'src/lib/auth/api-context.ts',
      'src/app/api/account/api-keys/route.ts',
    ],
  },
  mcp_access: {
    label: 'MCP access',
    description: 'The MCP server uses the same public API keys and scopes.',
    status: 'implemented',
    sources: ['mcp-server/src/client.ts', 'mcp-server/src/index.ts'],
  },
  webhooks: {
    label: 'Outbound webhooks',
    description:
      'Register endpoints and deliver workspace events to external systems.',
    status: 'implemented',
    sources: [
      'src/app/api/v1/webhooks/route.ts',
      'src/lib/webhooks/deliver.ts',
    ],
  },
  contact_import: {
    label: 'Contact import',
    description: 'Import contacts and tags from CSV.',
    status: 'implemented',
    sources: ['src/components/contacts/import-modal.tsx'],
  },
  broadcast_import: {
    label: 'Audience import',
    description: 'Use a CSV file as a broadcast audience.',
    status: 'implemented',
    sources: ['src/components/broadcasts/step2-select-audience.tsx'],
  },
  broadcast_export: {
    label: 'Broadcast export',
    description: 'Download broadcast recipient results as CSV.',
    status: 'implemented',
    sources: ['src/app/(dashboard)/broadcasts/[id]/page.tsx'],
  },
  contact_export: {
    label: 'Contact export',
    description:
      'Existing permission key without a dedicated contact CSV export.',
    status: 'reserved',
    sources: [],
  },
  branding: {
    label: 'Workspace branding',
    description:
      'Custom workspace logos and white-label branding are unavailable.',
    status: 'reserved',
    sources: [],
  },
} as const satisfies Record<string, FeatureDefinition>;

export type PackageFeature = keyof typeof packageFeatureRegistry;
export type FeaturePermissions = Partial<Record<PackageFeature, boolean>>;

export function isPackageFeature(key: string): key is PackageFeature {
  return Object.hasOwn(packageFeatureRegistry, key);
}

// Omitted permissions are unspecified. In particular, old terms never
// inherit values from the current catalog or descriptive feature text.
export function isFeaturePermissions(
  input: unknown
): input is FeaturePermissions {
  if (input === null || typeof input !== 'object' || Array.isArray(input))
    return false;
  const prototype = Object.getPrototypeOf(input);
  return (
    (prototype === Object.prototype || prototype === null) &&
    Object.entries(input).every(
      ([key, value]) => isPackageFeature(key) && typeof value === 'boolean'
    )
  );
}

export function featureFields() {
  return Object.fromEntries(
    Object.entries(packageFeatureRegistry).map(([key, feature]) => [
      key,
      [
        feature.label + (feature.status === 'reserved' ? ' (reserved)' : ''),
        'boolean',
      ] as const,
    ])
  ) as Record<PackageFeature, readonly [string, 'boolean']>;
}
