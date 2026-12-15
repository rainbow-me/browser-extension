import { beforeEach, describe, expect, it } from 'vitest';

import { useTabNavigation } from './tabNavigation';

describe('home tab persistence after NFT retirement', () => {
  beforeEach(async () => {
    // fake-browser's default lastError object would make Chrome storage reject.
    Object.defineProperty(chrome.runtime, 'lastError', {
      value: undefined,
      configurable: true,
    });
    await useTabNavigation.setState({ selectedTab: 'tokens' });
  });

  it.each(['nfts', 'tokens', 'activity', 'rewards'])(
    'restores the legacy %s selection without losing supported tabs',
    async (selectedTab) => {
      await chrome.storage.local.set({
        'rainbow.zustand.tabNavigation': {
          state: { selectedTab },
          version: 1,
        },
      });

      await useTabNavigation.persist.rehydrate();

      const expectedTab = selectedTab === 'nfts' ? 'tokens' : selectedTab;
      expect(useTabNavigation.getState().selectedTab).toBe(expectedTab);
      const saved = await chrome.storage.local.get(
        'rainbow.zustand.tabNavigation',
      );
      expect(saved['rainbow.zustand.tabNavigation']).toMatchObject({
        state: { selectedTab: expectedTab },
        version: 2,
      });
    },
  );

  it('can select and persist a supported tab after migration', async () => {
    await useTabNavigation.getState().setSelectedTab('activity');
    await useTabNavigation.persist.rehydrate();
    expect(useTabNavigation.getState().selectedTab).toBe('activity');
  });
});
