// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import Disclosure from '../src/components/SignalResearchDisclosure.jsx';
const mounted = vi.hoisted(() => vi.fn());
vi.mock('../src/components/SignalResearchTools.jsx', () => ({ default: () => { mounted(); return <div data-testid="heavy-research" />; } }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key) => key }) }));
afterEach(cleanup);
it('does not mount research computations until opened, and unmounts on close', async () => {
 const { container } = render(<Disclosure signal={{ coin: { id: 'bitcoin' }, timeframe: 7 }} />);
 expect(mounted).not.toHaveBeenCalled();
 const details = container.querySelector('details');
 await act(async () => { details.open = true; fireEvent(details, new Event('toggle')); });
 await waitFor(() => expect(screen.getByTestId('heavy-research')).toBeTruthy());
 await act(async () => { details.open = false; fireEvent(details, new Event('toggle')); });
 expect(screen.queryByTestId('heavy-research')).toBeNull();
});
