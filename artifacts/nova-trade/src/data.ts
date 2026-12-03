export interface Feature {
  icon: string;
  title: string;
  description: string;
}

export const features: Feature[] = [
  { icon: 'Zap', title: 'Lightning Execution', description: 'Average order execution in under 12ms with direct market access and no dealing desk intervention.' },
  { icon: 'Shield', title: 'Segregated Funds', description: 'Your capital is held in segregated tier-1 bank accounts, fully separated from company assets.' },
  { icon: 'TrendingUp', title: 'Tight Spreads', description: 'Trade 60+ currency pairs with institutional-grade spreads starting from 0.0 pips on raw accounts.' },
  { icon: 'Lock', title: 'Bank-Grade Security', description: '256-bit SSL encryption, two-factor authentication, and negative balance protection on every account.' },
  { icon: 'BarChart3', title: 'Advanced Charting', description: 'Professional TradingView-powered charts with 100+ indicators and multi-timeframe analysis built in.' },
  { icon: 'Globe', title: '24/5 Support', description: 'Dedicated multilingual support specialists available around the clock across all global trading sessions.' },
];

export interface Stat {
  value: string;
  label: string;
}

export const stats: Stat[] = [
  { value: '1.2M+', label: 'Active Traders' },
  { value: '$8.4B+', label: 'Monthly Volume' },
  { value: '12ms', label: 'Avg. Execution' },
  { value: '60+', label: 'Currency Pairs' },
  { value: '15+', label: 'Industry Awards' },
  { value: '99.99%', label: 'Uptime' },
];

export interface AccountTier {
  name: string;
  price: string;
  tagline: string;
  features: string[];
  highlighted: boolean;
  minDeposit: string;
}

export const accountTiers: AccountTier[] = [
  {
    name: 'Standard',
    price: '$0',
    tagline: 'Perfect for new traders getting started',
    minDeposit: 'No minimum',
    features: ['Spreads from 1.2 pips', 'No commission', 'Leverage up to 1:30', 'Standard & micro lots', 'Full charting suite'],
    highlighted: false,
  },
  {
    name: 'Raw ECN',
    price: '$200',
    tagline: 'For active day traders & scalpers',
    minDeposit: '$200 minimum',
    features: ['Spreads from 0.0 pips', '$3.50 commission per lot', 'Leverage up to 1:500', 'Priority execution queue', 'VPS hosting included'],
    highlighted: true,
  },
  {
    name: 'VIP',
    price: '$50K',
    tagline: 'Institutional-grade for professionals',
    minDeposit: '$50,000 minimum',
    features: ['Spreads from 0.0 pips', 'Zero commission', 'Leverage up to 1:500', 'Dedicated account manager', 'Premium market research'],
    highlighted: false,
  },
];
