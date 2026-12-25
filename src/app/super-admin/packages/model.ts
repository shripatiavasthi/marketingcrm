import { readConfiguration, type Configuration } from './configuration';
import { CURRENCIES } from '@/lib/currency';

export type Plan = Partial<Configuration> & {
  id: string;
  revision: string;
  name: string;
  description: string;
  months: number;
  price: number;
  currency: string;
  features: string[];
  available: boolean;
};
export type Term = {
  id: string;
  account_id: string;
  is_trial?: boolean;
  package_id: string;
  starts_on: string;
  expires_on: string;
  snapshot: Pick<Plan, 'name' | 'price' | 'currency' | 'months'> &
    Partial<Configuration>;
};

export function duration(months: number) {
  if (months % 12 === 0)
    return months === 12 ? '1 year' : months / 12 + ' years';
  return months === 1 ? '1 month' : months + ' months';
}

export function money(plan: Pick<Plan, 'price' | 'currency'>) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: plan.currency,
    minimumFractionDigits: 0,
  }).format(plan.price);
}

export function displayDate(date: string) {
  return new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(date));
}

export type DetailErrors = Partial<
  Record<
    'name' | 'description' | 'features' | 'months' | 'currency' | 'price',
    string
  >
>;

export function packageDetails(form: FormData) {
  const field = (key: string) => String(form.get(key) ?? '').trim();
  const name = field('name');
  const description = field('description');
  const monthText = field('months');
  const months = Number(monthText);
  const currency = field('currency');
  const price = field('price');
  const features = [
    ...new Set(
      field('features')
        .split('\n')
        .map((v) => v.trim())
        .filter(Boolean)
    ),
  ];
  const errors: DetailErrors = {};
  if (!name || name.length > 80)
    errors.name = 'Enter a package name of up to 80 characters.';
  if (description.length > 300)
    errors.description = 'Use up to 300 characters.';
  if (
    !features.length ||
    features.length > 40 ||
    features.some((f) => f.length > 160)
  )
    errors.features = 'Enter 1 to 40 features, up to 160 characters each.';
  if (!CURRENCIES.some((c) => c.code === currency))
    errors.currency = 'Select a valid currency.';
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(price))
    errors.price =
      'Enter a price from 0 to 9,999,999,999.99 with up to two decimal places.';
  else if (currency === 'JPY' && !Number.isInteger(Number(price)))
    errors.price = 'Enter a whole amount in yen.';
  if (!/^\d+$/.test(monthText) || months < 1 || months > 120)
    errors.months = 'Enter a duration from 1 to 120 whole months.';
  return {
    errors,
    values: {
      name,
      description,
      months,
      currency,
      price: Number(price),
      features,
      available: form.has('available'),
    },
  };
}

export function readPlan(form: FormData) {
  const { errors, values } = packageDetails(form);
  const error = Object.values(errors)[0];
  if (error) return { error };
  const config = readConfiguration(form);
  if (config.error) return { error: config.error };
  return {
    values: {
      ...config.values,
      ...values,
    },
  };
}

export function packageCopyName(plan: Plan, plans: Plan[]) {
  const names = new Set(
    plans
      .filter((p) => p.months === plan.months && p.currency === plan.currency)
      .map((p) => p.name.toLowerCase())
  );
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? ' (copy)' : ' (copy ' + n + ')';
    const name =
      plan.name
        .slice(0, 80 - suffix.length)
        .replace(/[\uD800-\uDBFF]$/, '')
        .trimEnd() + suffix;
    if (!names.has(name.toLowerCase())) return name;
  }
}
