'use client';

import { useState } from 'react';
import { Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  readStoredLimits,
  type ResourceLimit,
} from '@/lib/subscriptions/resource-limits';
import { ConfigurationSummary } from './configuration-summary';
import { PackageControl } from './controls';
import { duration, money, type Plan } from './model';

function limit(value: ResourceLimit | undefined, unit = '') {
  if (value === undefined) return 'Invalid settings';
  if (value === null) return 'Unlimited';
  if (value === 0) return 'Disabled (0)';
  return value.toLocaleString('en-IN') + unit;
}

function PackageFacts({ plan, active }: { plan: Plan; active: number }) {
  const limits = readStoredLimits(plan).values?.capacity;
  const rows = [
    ['Users', limit(limits?.maxUsers)],
    ['Contacts', limit(limits?.maxContacts)],
    ['Storage', limit(limits?.maxStorageMB, ' MB')],
    ['Active subscriptions', active.toLocaleString('en-IN')],
  ];
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span
          className={
            plan.available
              ? 'bg-primary/10 text-primary rounded-full px-2.5 py-1'
              : 'bg-muted text-muted-foreground rounded-full px-2.5 py-1'
          }
        >
          {plan.available ? 'Available' : 'Unavailable'}
        </span>
        <span>{duration(plan.months)}</span>
      </div>
      <div className="break-words">
        <strong className="text-2xl tracking-tight">{money(plan)}</strong>
        <span className="text-muted-foreground text-xs">
          {' '}
          {plan.currency} full term
        </span>
        <p className="text-muted-foreground text-sm">
          {money({ currency: plan.currency, price: plan.price / plan.months })}{' '}
          / month effective
        </p>
      </div>
      <dl className="space-y-2 border-t pt-4 text-sm tabular-nums">
        {rows.map(([label, value]) => (
          <div className="flex flex-wrap justify-between gap-x-2" key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Preview({ plan, active }: { plan: Plan; active: number }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        <Eye />
        Preview
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto break-words sm:max-w-xl">
        <DialogHeader className="pr-6">
          <DialogTitle>{plan.name}</DialogTitle>
          <DialogDescription>
            Current catalog offer. Existing subscriptions keep their booked
            terms.
          </DialogDescription>
        </DialogHeader>
        <PackageFacts plan={plan} active={active} />
        {plan.description && (
          <p className="text-sm whitespace-pre-line">{plan.description}</p>
        )}
        <div className="border-t pt-4 text-sm">
          <h3 className="font-medium">Included features</h3>
          <ul className="text-muted-foreground mt-2 list-disc space-y-1 pl-5">
            {plan.features.map((feature) => (
              <li key={feature}>{feature}</li>
            ))}
          </ul>
        </div>
        <ConfigurationSummary config={plan} title="Package settings" expanded />
      </DialogContent>
    </Dialog>
  );
}

const selectStyle =
  'min-w-0 rounded-lg border bg-background px-2 py-1.5 text-sm';

export function PackageGrid({
  plans,
  activeCounts,
}: {
  plans: Plan[];
  activeCounts: Record<string, number>;
}) {
  const [query, setQuery] = useState('');
  const [availability, setAvailability] = useState('');
  const [months, setMonths] = useState('');
  const search = query.trim().toLowerCase();
  const durations = [...new Set(plans.map((p) => p.months))].sort(
    (a, b) => a - b
  );
  const matches = plans.filter(
    (p) =>
      (!availability || p.available === (availability === 'available')) &&
      (!months || p.months === Number(months)) &&
      (!search ||
        [p.name, p.description, ...p.features].some((text) =>
          text.toLowerCase().includes(search)
        ))
  );
  return (
    <section aria-label="Package catalog" className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <Input
          type="search"
          aria-label="Search packages"
          placeholder="Search packages or features"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="sm:w-auto sm:flex-1 sm:basis-52"
        />
        <select
          className={selectStyle}
          aria-label="Availability"
          value={availability}
          onChange={(e) => setAvailability(e.target.value)}
        >
          <option value="">All statuses</option>
          <option value="available">Available</option>
          <option value="unavailable">Unavailable</option>
        </select>
        <select
          className={selectStyle}
          aria-label="Duration"
          value={months}
          onChange={(e) => setMonths(e.target.value)}
        >
          <option value="">All durations</option>
          {durations.map((m) => (
            <option key={m} value={m}>
              {duration(m)}
            </option>
          ))}
        </select>
        {(query || availability || months) && (
          <Button
            variant="ghost"
            onClick={() => {
              setQuery('');
              setAvailability('');
              setMonths('');
            }}
          >
            Clear filters
          </Button>
        )}
      </div>
      {!matches.length ? (
        <p
          role="status"
          className="text-muted-foreground rounded-xl border border-dashed p-8 text-center text-sm"
        >
          No packages match these filters.
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {matches.map((plan) => {
            const active = activeCounts[plan.id] ?? 0;
            return (
              <li
                key={plan.id + plan.revision}
                className="bg-card flex min-w-0 flex-col gap-4 rounded-xl border p-5 shadow-sm"
              >
                <h2 className="text-lg font-semibold break-words">
                  {plan.name}
                </h2>
                <PackageFacts plan={plan} active={active} />
                <div className="mt-auto flex flex-wrap gap-2 border-t pt-4">
                  <Preview plan={plan} active={active} />
                  <PackageControl
                    kind="catalog"
                    plan={plan}
                    copyPlans={plans}
                  />
                  <PackageControl kind="catalog" plan={plan} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
