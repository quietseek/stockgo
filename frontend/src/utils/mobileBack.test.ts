import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BACK_PRIORITY,
  clearBackHandlers,
  dispatchMobileBack,
  registerBackHandler,
} from './mobileBack';

describe('mobileBack handler stack', () => {
  beforeEach(() => {
    clearBackHandlers();
  });

  it('dispatches highest priority first, then LIFO within the same priority', () => {
    const order: string[] = [];

    const unsubRoot = registerBackHandler(() => {
      order.push('root');
      return true;
    }, BACK_PRIORITY.ROOT);
    const unsubSubview = registerBackHandler(() => {
      order.push('subview');
      unsubSubview();
    }, BACK_PRIORITY.SUBVIEW);
    const unsubModal1 = registerBackHandler(() => {
      order.push('modal1');
      unsubModal1();
    }, BACK_PRIORITY.MODAL);
    const unsubModal2 = registerBackHandler(() => {
      order.push('modal2');
      unsubModal2();
    }, BACK_PRIORITY.MODAL);
    const unsubOverlay = registerBackHandler(() => {
      order.push('overlay');
      unsubOverlay();
    }, BACK_PRIORITY.OVERLAY);

    expect(dispatchMobileBack()).toBe(true);
    expect(dispatchMobileBack()).toBe(true);
    expect(dispatchMobileBack()).toBe(true);
    expect(dispatchMobileBack()).toBe(true);
    expect(dispatchMobileBack()).toBe(true);

    expect(order).toEqual(['overlay', 'modal2', 'modal1', 'subview', 'root']);
    unsubRoot();
  });

  it('falls through when a handler returns false and returns false if unhandled', () => {
    const rootSpy = vi.fn(() => false);
    const subSpy = vi.fn(() => false);

    registerBackHandler(rootSpy, BACK_PRIORITY.ROOT);
    registerBackHandler(subSpy, BACK_PRIORITY.SUBVIEW);

    expect(dispatchMobileBack()).toBe(false);
    expect(subSpy).toHaveBeenCalledTimes(1);
    expect(rootSpy).toHaveBeenCalledTimes(1);
  });

  it('supports double-back-to-exit at root', () => {
    let armed = false;
    registerBackHandler(() => {
      if (armed) return false;
      armed = true;
      return true;
    }, BACK_PRIORITY.ROOT);

    expect(dispatchMobileBack()).toBe(true);
    expect(dispatchMobileBack()).toBe(false);
  });
});
