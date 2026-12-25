import {
  isPackageFeature,
  packageFeatureRegistry,
} from '@/lib/subscriptions/feature-registry';
import {
  DEFAULT_RESOURCE_LIMITS,
  toStoredLimits,
  isResourceLimit,
} from '@/lib/subscriptions/resource-limits';
import { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { EditorSection } from './editor-section';
import {
  sections,
  sectionKeys,
  type Section,
  type Configuration,
  type FieldKind,
} from './configuration';

type Setting = number | boolean | string | null;

const hints: Record<Section, string> = {
  capacity_limits:
    'Set workspace capacity. Zero means disabled. Blank limits stay unspecified.',
  monthly_limits:
    'Set monthly allowances for the whole workspace. Zero means disabled.',
  feature_permissions:
    'Switch a feature on or off, or reset it to unspecified. Reserved features are not available yet.',
  commercial_policies:
    'Record trial, renewal and expiry preferences for future terms.',
};

export function ConfigurationFields({
  plan,
}: {
  plan?: Partial<Configuration>;
}) {
  const initial: Partial<Configuration> =
    plan ?? toStoredLimits(DEFAULT_RESOURCE_LIMITS);
  return (
    <>
      {sectionKeys.map((section, index) => (
        <SettingsGroup
          key={section}
          section={section}
          number={index + 3}
          initial={initial[section] ?? {}}
        />
      ))}
    </>
  );
}

function SettingsGroup({
  section,
  initial,
  number,
}: {
  section: Section;
  initial: Record<string, Setting>;
  number: number;
}) {
  const [settings, setSettings] = useState(initial);
  const { title } = sections[section];
  const fields: Record<string, readonly [string, FieldKind]> =
    sections[section].fields;
  function change(name: string, value: Setting | undefined) {
    setSettings((previous) => {
      const next = { ...previous };
      if (value === undefined) delete next[name];
      else next[name] = value;
      return next;
    });
  }
  return (
    <EditorSection
      number={number}
      title={title}
      summary={Object.keys(settings).length + ' set'}
    >
      <p className="text-muted-foreground text-xs">{hints[section]}</p>
      <input type="hidden" name={section} value={JSON.stringify(settings)} />
      <div className="grid gap-3 sm:grid-cols-2">
        {Object.entries(fields).map(([name, [label, kind]]) => {
          const value = settings[name];
          const update = (v: Setting | undefined) => change(name, v);
          if (kind === 'limit' || kind === 'days')
            return (
              <NumericSetting
                key={name}
                label={label}
                limit={kind === 'limit'}
                value={value}
                update={update}
              />
            );
          if (kind === 'boolean')
            return (
              <div
                key={name}
                className="flex min-w-0 flex-col gap-2 rounded-lg border p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{label}</span>
                  <Switch
                    aria-label={label}
                    checked={value === true}
                    onCheckedChange={update}
                  />
                </div>
                {section === 'feature_permissions' &&
                  isPackageFeature(name) && (
                    <p className="text-muted-foreground text-xs">
                      {packageFeatureRegistry[name].description}
                    </p>
                  )}
                <div className="mt-auto flex items-center justify-between text-xs">
                  <span
                    className={
                      value === true ? 'text-primary' : 'text-muted-foreground'
                    }
                  >
                    {value === undefined
                      ? 'Unspecified'
                      : value
                        ? 'Allowed'
                        : 'Disabled'}
                  </span>
                  {value !== undefined && (
                    <button
                      type="button"
                      className="underline underline-offset-2"
                      aria-label={'Reset ' + label}
                      onClick={() => update(undefined)}
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
            );
          return (
            <label key={name} className="grid content-start gap-1.5">
              {label}
              <select
                className="bg-background min-w-0 rounded-lg border p-2 text-sm"
                value={String(value ?? '')}
                onChange={(e) => update(e.target.value || undefined)}
              >
                <option value="">Unspecified</option>
                {kind.map((v) => (
                  <option key={v} value={v}>
                    {v.charAt(0).toUpperCase() +
                      v.slice(1).replaceAll('_', ' ')}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
      </div>
    </EditorSection>
  );
}

function NumericSetting({
  label,
  limit,
  value,
  update,
}: {
  label: string;
  limit: boolean;
  value: Setting | undefined;
  update: (v: Setting | undefined) => void;
}) {
  const id = useId();
  const [text, setText] = useState(
    typeof value === 'number' ? String(value) : ''
  );
  const [badInput, setBadInput] = useState(false);
  const unlimited = value === null;
  const invalid = !unlimited && (badInput || !isResourceLimit(Number(text)));
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <label htmlFor={id}>{label}</label>
        {limit && (
          <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              className="accent-primary"
              aria-label={'Unlimited ' + label}
              checked={unlimited}
              onChange={(e) => {
                setBadInput(false);
                update(
                  e.target.checked
                    ? null
                    : text === ''
                      ? undefined
                      : Number(text)
                );
              }}
            />
            Unlimited
          </label>
        )}
      </div>
      <Input
        id={id}
        type="number"
        min={0}
        step={1}
        max={Number.MAX_SAFE_INTEGER}
        placeholder={unlimited ? 'Unlimited' : 'Unspecified'}
        disabled={unlimited}
        aria-invalid={invalid}
        aria-describedby={invalid ? id + '-error' : undefined}
        value={unlimited ? '' : text}
        onChange={(e) => {
          const input = e.currentTarget;
          setText(input.value);
          setBadInput(input.validity.badInput);
          update(input.value === '' ? undefined : input.valueAsNumber);
        }}
      />
      {invalid && (
        <p id={id + '-error'} className="text-destructive text-xs">
          Enter a whole number from 0 to{' '}
          {Number.MAX_SAFE_INTEGER.toLocaleString('en-US')}.
        </p>
      )}
    </div>
  );
}
