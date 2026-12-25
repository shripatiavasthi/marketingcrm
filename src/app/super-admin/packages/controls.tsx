'use client';

import { useId, useState, useTransition } from 'react';
import { Copy, Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { CURRENCIES } from '@/lib/currency';
import { EditorSection } from './editor-section';
import { ConfigurationFields } from './configuration-fields';
import { assignPackage, assignTrial, savePackage } from './actions';
import {
  displayDate,
  duration,
  money,
  packageCopyName,
  packageDetails,
  type DetailErrors,
  type Plan,
} from './model';

const selectStyle =
  'w-full min-w-0 rounded-lg border bg-background p-2 text-sm';
type Props =
  | { kind: 'catalog'; plan?: Plan; copyPlans?: Plan[] }
  | {
      kind: 'subscription' | 'trial' | 'schedule';
      account: string;
      name: string;
      previous?: string;
      renew?: boolean;
      start: string;
      plans: Plan[];
    };

export function PackageControl(props: Props) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState('');
  const copyPlans = props.kind === 'catalog' ? props.copyPlans : undefined;
  const edit = props.kind === 'catalog' && props.plan && !copyPlans;
  const title =
    props.kind === 'catalog'
      ? copyPlans
        ? 'Duplicate package'
        : edit
          ? 'Edit package'
          : 'Create package'
      : props.kind === 'trial'
        ? 'Start trial'
        : props.kind === 'schedule'
          ? 'Schedule different package'
          : props.renew
            ? 'Renew subscription'
            : 'Assign package';
  const catalog = props.kind === 'catalog';
  const [confirmed, setConfirmed] = useState(false);
  const [errors, setErrors] = useState<DetailErrors>({});
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) {
          setOpen(next);
          setError('');
          setErrors({});
          setConfirmed(false);
        }
      }}
    >
      <DialogTrigger
        render={
          <Button
            size={edit || copyPlans ? 'sm' : 'default'}
            variant={edit || copyPlans || !catalog ? 'outline' : 'default'}
          />
        }
      >
        {props.kind === 'catalog' &&
          (copyPlans ? <Copy /> : edit ? <Pencil /> : <Plus />)}
        {copyPlans ? 'Duplicate' : edit ? 'Edit' : title}
      </DialogTrigger>
      <DialogContent
        className={
          catalog
            ? 'max-h-[92dvh] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden p-0 sm:max-w-3xl'
            : 'max-h-[90dvh] overflow-y-auto sm:max-w-lg'
        }
      >
        <DialogHeader
          className={
            catalog ? 'border-b p-4 pr-10 sm:px-6 sm:pr-12' : undefined
          }
        >
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="break-words">
            {props.kind === 'catalog'
              ? 'Changes apply to future assignments and renewals. Limits and permissions are saved but not enforced.'
              : props.name}
          </DialogDescription>
        </DialogHeader>
        <form
          className={
            catalog
              ? 'flex min-h-0 min-w-0 flex-col'
              : 'space-y-4 [&_label]:grid [&_label]:gap-1.5'
          }
          noValidate={catalog}
          onChange={(event) => {
            setError('');
            if (!(
              event.target instanceof HTMLInputElement &&
              event.target.name === 'confirmed'
            ))
              setConfirmed(false);
          }}
          onSubmit={(event) => {
            event.preventDefault();
            if (pending) return;
            const form = new FormData(event.currentTarget);
            if (catalog) {
              const { errors: issues } = packageDetails(form);
              setErrors(issues);
              const first = Array.from(event.currentTarget.elements).find(
                (el) =>
                  el instanceof HTMLElement &&
                  (Object.hasOwn(issues, el.getAttribute('name') ?? '') ||
                    el.matches(
                      ':invalid, input[type=number]:not([name])[aria-invalid=true]'
                    ))
              );
              if (first instanceof HTMLElement) {
                const section = first.closest('details');
                if (section) section.open = true;
                first.focus();
                first.scrollIntoView({ block: 'center' });
                return;
              }
            }
            startTransition(async () => {
              try {
                const action =
                  props.kind === 'catalog'
                    ? savePackage
                    : props.kind === 'trial'
                      ? assignTrial
                      : assignPackage;
                const result = await action({}, form);
                if (result.success) {
                  setOpen(false);
                  toast.success(result.success);
                } else setError(result.error || 'Could not save changes.');
              } catch {
                setError(
                  'Could not confirm the change. Refresh before trying again.'
                );
              }
            });
          }}
        >
          {props.kind === 'catalog' ? (
            <CatalogFields
              plan={props.plan}
              copyPlans={copyPlans}
              errors={errors}
              setErrors={setErrors}
            />
          ) : (
            <fieldset className="min-w-0 space-y-4" disabled={pending}>
              <input type="hidden" name="workspace" value={props.account} />
              <input
                type="hidden"
                name="previous"
                value={props.previous ?? ''}
              />
              <label>
                Package
                <select
                  className={selectStyle}
                  name="plan"
                  required
                  defaultValue={
                    props.renew
                      ? props.plans[0].id + ':' + props.plans[0].revision
                      : ''
                  }
                >
                  <option disabled value="">
                    Choose a package
                  </option>
                  {props.plans.map((p) => (
                    <option key={p.id} value={p.id + ':' + p.revision}>
                      {p.name} · {duration(p.months)} {p.currency} ·{' '}
                      {props.kind === 'trial'
                        ? `${p.commercial_policies?.trial_days} day trial`
                        : money(p)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Reason
                <Textarea
                  required
                  name="reason"
                  maxLength={500}
                  placeholder="For the subscription history"
                />
              </label>
              <p className="text-muted-foreground text-sm">
                {props.kind === 'trial' ? (
                  <>
                    The trial starts today ({displayDate(props.start)} UTC).
                    Each workspace can use one trial. No automatic renewal or
                    charge.
                  </>
                ) : (
                  <>
                    The new term starts on {displayDate(props.start)} (UTC). No
                    payment will be collected.
                  </>
                )}
              </p>
              <label className="!flex items-start gap-2">
                <input
                  type="checkbox"
                  name="confirmed"
                  required
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  className="accent-primary mt-1"
                />
                Confirm {title.toLowerCase()} for this workspace
              </label>
            </fieldset>
          )}
          <div
            className={
              catalog ? 'space-y-2 border-t px-4 py-3 sm:px-6' : 'space-y-3'
            }
          >
            {error && (
              <p className="text-destructive text-sm" role="alert">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              {catalog && (
                <DialogClose
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      disabled={pending}
                    />
                  }
                >
                  Cancel
                </DialogClose>
              )}
              <Button
                type="submit"
                disabled={pending}
                className={catalog ? 'flex-1 sm:flex-none' : 'w-full'}
              >
                {pending ? 'Saving…' : edit ? 'Save changes' : title}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CatalogFields({
  plan,
  copyPlans,
  errors,
  setErrors,
}: {
  plan?: Plan;
  copyPlans?: Plan[];
  errors: DetailErrors;
  setErrors: (errors: DetailErrors) => void;
}) {
  const [initialName] = useState(() =>
    plan && copyPlans ? packageCopyName(plan, copyPlans) : plan?.name
  );
  const [months, setMonths] = useState(String(plan?.months ?? 6));
  const id = useId();
  function validate(element: HTMLElement, force = false) {
    const form = element.closest('form');
    if (!form) return;
    const key = element.getAttribute('name') as keyof DetailErrors | null;
    if (!key) return;
    const data = new FormData(form);
    const issues = packageDetails(data).errors;
    const next = { ...errors };
    if (force || errors[key] || element.matches('input[type=number]'))
      next[key] = issues[key];
    if (key === 'currency' && (errors.price || data.get('price')))
      next.price = issues.price;
    setErrors(next);
  }
  function field(key: keyof DetailErrors) {
    return {
      name: key,
      'aria-invalid': Boolean(errors[key]),
      'aria-describedby': errors[key] ? id + key : undefined,
    };
  }
  function feedback(key: keyof DetailErrors) {
    return (
      errors[key] && (
        <span id={id + key} className="text-destructive text-xs">
          {errors[key]}
        </span>
      )
    );
  }
  return (
    <div
      className="bg-muted/30 min-h-0 space-y-3 overflow-y-auto overscroll-contain p-3 sm:p-6"
      onBlur={(e) => validate(e.target, true)}
      onChange={(e) => validate(e.target as HTMLElement)}
    >
      {plan && !copyPlans && (
        <>
          <input type="hidden" name="id" value={plan.id} />
          <input type="hidden" name="revision" value={plan.revision} />
        </>
      )}
      <EditorSection number={1} title="Basic Information">
        <label className="grid gap-1.5">
          Package name
          <Input
            {...field('name')}
            required
            maxLength={80}
            placeholder="Business"
            defaultValue={initialName}
          />
          {feedback('name')}
        </label>
        <label className="grid gap-1.5">
          Short description (optional)
          <Input
            {...field('description')}
            maxLength={300}
            defaultValue={plan?.description}
          />
          {feedback('description')}
        </label>
        <label className="grid gap-1.5">
          Included features
          <span className="text-muted-foreground text-xs">
            Display text only. Enter one feature per line.
          </span>
          <textarea
            {...field('features')}
            className={selectStyle + ' aria-invalid:border-destructive'}
            required
            rows={3}
            placeholder={'Shared inbox\n5 team members\nPriority support'}
            defaultValue={plan?.features.join('\n')}
          />
          {feedback('features')}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="available"
            className="accent-primary"
            defaultChecked={plan?.available ?? true}
          />
          Available for assignment and renewal
        </label>
      </EditorSection>
      <EditorSection number={2} title="Pricing and Duration">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid content-start gap-1.5">
            Currency
            <select
              {...field('currency')}
              className={selectStyle}
              defaultValue={plan?.currency ?? 'INR'}
            >
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.symbol})
                </option>
              ))}
            </select>
            {feedback('currency')}
          </label>
          <label className="grid content-start gap-1.5">
            Total price for term
            <Input
              {...field('price')}
              type="number"
              min="0"
              max="9999999999.99"
              step="0.01"
              required
              defaultValue={plan?.price}
              placeholder="0.00"
            />
            {feedback('price')}
          </label>
          <label className="grid content-start gap-1.5">
            Duration in months
            <Input
              {...field('months')}
              type="number"
              min={1}
              max={120}
              required
              value={months}
              onChange={(e) => setMonths(e.target.value)}
            />
            {feedback('months')}
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          {[1, 3, 6, 12, 24].map((n) => (
            <Button
              key={n}
              type="button"
              size="sm"
              variant={months === String(n) ? 'default' : 'outline'}
              aria-pressed={months === String(n)}
              onClick={() => {
                setMonths(String(n));
                setErrors({ ...errors, months: undefined });
              }}
            >
              {duration(n)}
            </Button>
          ))}
        </div>
      </EditorSection>
      <ConfigurationFields plan={plan} />
    </div>
  );
}
