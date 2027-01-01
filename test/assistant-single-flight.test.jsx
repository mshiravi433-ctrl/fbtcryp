// @vitest-environment jsdom
import React,{StrictMode,useEffect} from 'react';
import {afterEach,it,expect,vi} from 'vitest';
import {renderHook,render,act,cleanup} from '@testing-library/react';
import {useSingleFlightTask} from '../src/hooks/useSingleFlightTask.js';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
afterEach(()=>cleanup());
it('coalesces twenty concurrent status reads and permits a new read after completion',async()=>{
  const gate=deferred(),commit=vi.fn(),task=vi.fn(async({isCurrent})=>{const value=await gate.promise;if(isCurrent())commit(value);});
  const{result}=renderHook(()=>useSingleFlightTask(task));
  const calls=Array.from({length:20},()=>result.current());
  expect(calls.every(p=>p===calls[0])).toBe(true);
  await act(async()=>{gate.resolve('observed');await Promise.all(calls);});
  expect(task).toHaveBeenCalledOnce();expect(commit).toHaveBeenCalledExactlyOnceWith('observed');
  await act(async()=>{await result.current();});expect(task).toHaveBeenCalledTimes(2);
});
it('aborts and ignores a late read after unmount, without leaving a stuck pending task',async()=>{
  const gate=deferred(),commit=vi.fn();let signal;
  const{result,unmount}=renderHook(()=>useSingleFlightTask(async context=>{signal=context.signal;const v=await gate.promise;if(context.isCurrent())commit(v);}));
  const run=result.current;const pending=run();await act(async()=>{});unmount();expect(signal.aborted).toBe(true);
  gate.resolve('obsolete');await pending;expect(commit).not.toHaveBeenCalled();expect(await run()).toBeUndefined();
});
it('recovers from a failed read without retrying it automatically',async()=>{
  const task=vi.fn().mockRejectedValueOnce(Error('unavailable')).mockResolvedValueOnce('fresh');
  const{result}=renderHook(()=>useSingleFlightTask(task));
  await expect(result.current()).rejects.toThrow('unavailable');expect(task).toHaveBeenCalledOnce();
  expect(await result.current()).toBe('fresh');expect(task).toHaveBeenCalledTimes(2);
});
it('uses the newest task closure after rerender without changing the stable action',async()=>{
  const values=[];const{result,rerender}=renderHook(({value})=>useSingleFlightTask(async()=>values.push(value)),{initialProps:{value:1}});
  const run=result.current;rerender({value:2});expect(result.current).toBe(run);await run();expect(values).toEqual([2]);
});
it('isolates StrictMode effect generations, publishing only the current result',async()=>{
  const task=vi.fn(),commit=vi.fn();
  function Probe(){const run=useSingleFlightTask(async({isCurrent})=>{task();await Promise.resolve();if(isCurrent())commit();});useEffect(()=>{void run();},[run]);return null;}
  await act(async()=>{render(<StrictMode><Probe/></StrictMode>);});
  expect(task).toHaveBeenCalledOnce();expect(commit).toHaveBeenCalledOnce();
});
