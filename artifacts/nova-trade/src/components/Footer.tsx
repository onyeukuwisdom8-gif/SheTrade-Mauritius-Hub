import { Twitter, Linkedin, Facebook, Instagram, Youtube } from 'lucide-react';
import SheTradeLogoSVG from '@/components/SheTradeLogoSVG';
import type { ToastType } from '@/components/Toast';

interface Props {
  notify?: (type: ToastType, message: string) => void;
}

const footerLinks = {
  Markets: ['Forex', 'Cryptocurrencies', 'Commodities', 'Indices', 'Stocks', 'ETFs'],
  Platform: ['Web Trader', 'Mobile App', 'MT5 Integration', 'Charting Tools', 'API Access', 'VPS Hosting'],
  Company: ['About Us', 'Regulation', 'Careers', 'Press', 'Partnerships', 'Contact'],
  Legal: ['Terms of Service', 'Privacy Policy', 'Risk Disclosure', 'Cookie Policy', 'AML Policy', 'Complaints'],
};

const sectionMap: Record<string, string> = {
  Forex: 'markets',
  Cryptocurrencies: 'markets',
  Commodities: 'markets',
  Indices: 'markets',
  Stocks: 'markets',
  ETFs: 'markets',
  'Web Trader': 'platforms',
  'Mobile App': 'platforms',
  'MT5 Integration': 'platforms',
  'Charting Tools': 'platforms',
  'API Access': 'platforms',
  'VPS Hosting': 'platforms',
  'About Us': 'about',
  Regulation: 'about',
  Contact: 'about',
};

export default function Footer({ notify }: Props) {
  const handleClick = (e: React.MouseEvent, label: string) => {
    const sectionId = sectionMap[label];
    if (sectionId) {
      e.preventDefault();
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
    } else {
      e.preventDefault();
      notify?.('info', `${label} page is coming soon. Contact support@shetrade.com for more info.`);
    }
  };

  return (
    <footer id="about" className="bg-surface-2 border-t border-border pt-16 pb-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-8 mb-12">
          <div className="col-span-2">
            <a href="#" className="flex items-center mb-4">
              <SheTradeLogoSVG height={48} variant="full" />
            </a>
            <p className="text-sm text-ink-soft/50 leading-relaxed mb-5 max-w-xs">
              A premium forex and CFD broker delivering institutional-grade trading to a global community of traders.
            </p>
            <div className="flex gap-3">
              {[
                { Icon: Twitter, label: 'Twitter' },
                { Icon: Linkedin, label: 'LinkedIn' },
                { Icon: Facebook, label: 'Facebook' },
                { Icon: Instagram, label: 'Instagram' },
                { Icon: Youtube, label: 'YouTube' },
              ].map(({ Icon, label }) => (
                <a
                  key={label}
                  href="#"
                  onClick={(e) => {
                    e.preventDefault();
                    notify?.('info', `Follow us on ${label} — social pages coming soon!`);
                  }}
                  className="w-9 h-9 rounded-lg border border-border flex items-center justify-center text-ink-soft/50 hover:text-gold-300 hover:border-gold-500/40 transition-colors"
                  aria-label={label}
                >
                  <Icon className="w-4 h-4" />
                </a>
              ))}
            </div>
          </div>

          {Object.entries(footerLinks).map(([title, links]) => (
            <div key={title}>
              <h4 className="text-sm font-semibold text-ink mb-4">{title}</h4>
              <ul className="space-y-2.5">
                {links.map((link) => (
                  <li key={link}>
                    <a
                      href="#"
                      onClick={(e) => handleClick(e, link)}
                      className="text-sm text-ink-soft/50 hover:text-gold-300 transition-colors cursor-pointer"
                    >
                      {link}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="border-t border-border pt-6">
          <div className="flex flex-col sm:flex-row justify-between items-center gap-4">
            <p className="text-xs text-ink-soft/40">
              © 2026 SheTrade Premium Hub. All rights reserved.
            </p>
            <div className="flex flex-wrap gap-4 text-xs text-ink-soft/40">
              <span className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-bull"></span> All systems operational
              </span>
              <span>SSL Secured</span>
            </div>
          </div>
          <div className="mt-6 p-4 bg-surface-3/50 rounded-lg border border-border/60">
            <p className="text-xs text-ink-soft/40 leading-relaxed">
              <strong className="text-ink-soft/60">Risk Warning:</strong> Trading foreign exchange and CFDs on margin carries a high level of risk and may not be suitable for all investors. Leverage can work against you as well as for you. Before deciding to trade, you should carefully consider your investment objectives, level of experience, and risk appetite. The possibility exists that you could sustain a loss of some or all of your initial investment. Never trade with money you cannot afford to lose.
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}
