import { sectionKeys, sections, type Configuration } from './configuration';

export function ConfigurationSummary({
  config,
  title,
  expanded,
  sectionsToShow,
}: {
  config: Partial<Configuration>;
  title?: string;
  expanded?: boolean;
  sectionsToShow?: typeof sectionKeys;
}) {
  const groups = (sectionsToShow ?? sectionKeys)
    .map((key) => {
      const { title, fields } = sections[key];
      const saved: Record<string, unknown> = config[key] ?? {};
      const entries = Object.keys(sectionsToShow ? fields : saved).map(
        (name) => {
          const value = saved[name];
          const labels: Record<string, readonly [string, unknown]> = fields;
          const label = Object.hasOwn(labels, name) ? labels[name][0] : name;
          return {
            label,
            name,
            text:
              value === undefined
                ? 'Unspecified'
                : value === 0 &&
                    (key === 'capacity_limits' || key === 'monthly_limits')
                  ? 'Disabled (0)'
                  : value === null
                    ? 'Unlimited'
                    : typeof value === 'boolean'
                      ? value
                        ? 'Allowed'
                        : 'Disabled'
                      : String(value).replaceAll('_', ' '),
          };
        }
      );
      return { title, entries };
    })
    .filter((g) => g.entries.length);
  if (!groups.length) return null;
  const content = groups.map((group) => (
    <div key={group.title} className="space-y-1 py-2">
      <h4 className="font-medium">{group.title}</h4>
      <dl className="text-muted-foreground space-y-1">
        {group.entries.map(({ label, name, text }) => (
          <div className="flex flex-wrap justify-between gap-x-2" key={name}>
            <dt>{label}</dt>
            <dd className="capitalize">{text}</dd>
          </div>
        ))}
      </dl>
    </div>
  ));
  if (!title) return <div className="text-sm">{content}</div>;
  return (
    <details open={expanded} className="my-2 text-xs">
      <summary className="text-primary cursor-pointer py-1 font-medium">
        {title}
      </summary>
      {content}
    </details>
  );
}
