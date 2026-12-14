// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import FarmDirectFeeNotice from '../src/components/Farm/FarmDirectFeeNotice';
import { FARM_DEPOSIT_COPY } from '../src/i18n/farmDepositCopy';
import en from '../src/i18n/locales/en.json';
import fa from '../src/i18n/locales/fa.json';
import { farmErrorLabel } from '../src/lib/defi/farmErrors';
const translate=dict=>(key, options={})=>key.split('.').reduce((v,k)=>v?.[k],dict)||options.defaultValue||key;
afterEach(cleanup);
it.each([en,fa])('discloses that a direct deposit earns no platform deposit fee',dict=>{
  render(<FarmDirectFeeNotice plan={{checks:{farmDepositFee:{mode:'direct',feeBps:0}}}} t={translate(dict)} />);
  expect(screen.getByTestId('farm-direct-fee-notice').textContent).toBe((dict.farm.depositFlow.directFee || FARM_DEPOSIT_COPY.directFee));
});
it('does not display a zero fee for a missing or routed plan',()=>{
  const {rerender}=render(<FarmDirectFeeNotice plan={null} t={translate(en)} />);
  expect(screen.queryByTestId('farm-direct-fee-notice')).toBeNull();
  rerender(<FarmDirectFeeNotice plan={{checks:{splitRouter:{feeBps:30n},farmDepositFee:{mode:'routed'}}}} t={translate(en)} />);
  expect(screen.queryByTestId('farm-direct-fee-notice')).toBeNull();
});
it.each(['FARM_FEE_ROUTER_UNAUDITED','FARM_FEE_UNVERIFIED'])('explains %s in Persian before a signature',code=>{
  const label=farmErrorLabel({code},translate(fa));
  expect(label).not.toContain(code);expect(label).toMatch(/[\u0600-\u06ff]/);
});
