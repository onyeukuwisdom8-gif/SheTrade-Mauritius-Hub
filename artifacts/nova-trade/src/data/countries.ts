import { getCountryDataList } from 'countries-list';

export interface Country {
  name: string;
  code: string;
  dialCode: string;
  currency: string;
  flag: string;
}

/** ISO country/territory data maintained by countries-list. */
export const COUNTRIES: Country[] = getCountryDataList()
  .map((country) => ({
    name: country.name,
    code: country.iso2,
    dialCode: country.phone[0] ? `+${country.phone[0]}` : '+',
    currency: country.currency[0] ?? 'XXX',
    flag: country.iso2,
  }))
  .sort((a, b) => a.name.localeCompare(b.name));
