// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
const api = vi.hoisted(()=>({ aiMemoryPrivacy:vi.fn(),aiUpdateMemoryPrivacy:vi.fn(),aiDeleteLegacyMemory:vi.fn(),prepareDurableIntentMemoryIdentity:vi.fn() }));
vi.mock('../src/lib/aiIntentClient.js',()=>api);
import LegacyIntentMemoryControls from '../src/components/LegacyIntentMemoryControls.jsx';
beforeEach(()=>{
  vi.clearAllMocks();api.aiMemoryPrivacy.mockResolvedValue({ok:true,policy:{enabled:false,revision:3,retentionDays:30}});
  api.aiUpdateMemoryPrivacy.mockResolvedValue({ok:true});api.aiDeleteLegacyMemory.mockResolvedValue({ok:true});
});
afterEach(()=>{cleanup();vi.restoreAllMocks();});
it('does not read, opt in or rotate identity on render',()=>{
  render(<LegacyIntentMemoryControls/>);expect(api.aiMemoryPrivacy).not.toHaveBeenCalled();expect(api.aiUpdateMemoryPrivacy).not.toHaveBeenCalled();expect(api.prepareDurableIntentMemoryIdentity).not.toHaveBeenCalled();
});
it('requires a deliberate separate consent action with current revision',async()=>{
  render(<LegacyIntentMemoryControls/>);fireEvent.click(screen.getByText('Load Intent memory status'));
  await screen.findByText('Chat summary storage disabled');expect(api.aiUpdateMemoryPrivacy).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Consent to Intent summary storage'));
  await waitFor(()=>expect(api.aiUpdateMemoryPrivacy).toHaveBeenCalledWith({enabled:true,revision:3,retentionDays:30,confirm:'UPDATE_INTENT_MEMORY_CONSENT'}));
});
it('delete is confirmed and does not promise deletion of other stores',async()=>{
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(false);
  render(<LegacyIntentMemoryControls/>);fireEvent.click(screen.getByText('Load Intent memory status'));await screen.findByText('Chat summary storage disabled');
  fireEvent.click(screen.getByText('Delete Intent summary and revoke consent'));expect(api.aiDeleteLegacyMemory).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);fireEvent.click(screen.getByText('Delete Intent summary and revoke consent'));
  await waitFor(()=>expect(api.aiDeleteLegacyMemory).toHaveBeenCalledWith(3));
  expect(confirm.mock.calls.at(-1)[0]).toMatch(/Other stores are not deleted/);
});
it('weak identity shows explicit upgrade confirmation and never automatically migrates records',async()=>{
  api.aiMemoryPrivacy.mockResolvedValueOnce({ok:false,error:'INTENT_MEMORY_STRONG_IDENTITY_REQUIRED'});
  const confirm=vi.spyOn(window,'confirm').mockReturnValue(false);
  render(<LegacyIntentMemoryControls/>);fireEvent.click(screen.getByText('Load Intent memory status'));
  const upgrade=await screen.findByText('Create secure identity with my confirmation');fireEvent.click(upgrade);expect(api.prepareDurableIntentMemoryIdentity).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);fireEvent.click(upgrade);await waitFor(()=>expect(api.prepareDurableIntentMemoryIdentity).toHaveBeenCalledOnce());
  expect(confirm.mock.calls.at(-1)[0]).toMatch(/Existing records will not migrate/);
});
it('the real identity helper uses secure random IDs and preserves existing IDs until an explicit upgrade',async()=>{
  const real=await vi.importActual('../src/lib/aiIntentClient.js');
  const key='fbt.ai.device.v1';window.localStorage.clear();window.localStorage.setItem(key,'old-weak-id');
  expect(window.localStorage.getItem(key)).toBe('old-weak-id');
  real.prepareDurableIntentMemoryIdentity();const secure=window.localStorage.getItem(key);
  expect(secure).toMatch(/^[a-f0-9]{64}$/);expect(window.localStorage.getItem(`${key}.before-durable`)).toBe('old-weak-id');
  real.prepareDurableIntentMemoryIdentity();expect(window.localStorage.getItem(key)).toBe(secure);window.localStorage.clear();
});
