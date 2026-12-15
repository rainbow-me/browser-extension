import { By, WebDriver } from 'selenium-webdriver';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  findElementByTestIdAndClick,
  getExtensionIdByName,
  getRootUrl,
  goToPopup,
  importWalletFlow,
  initDriverWithOptions,
  typeOnTextInput,
  waitUntilElementByTestIdIsPresent,
} from '../helpers';
import { TEST_VARIABLES } from '../walletVariables';

let driver: WebDriver;
let rootURL = getRootUrl();

describe('retired built-in NFT experience', () => {
  beforeAll(async () => {
    driver = await initDriverWithOptions({
      browser: process.env.BROWSER || 'chrome',
      os: process.env.OS || 'mac',
    });
    await driver.manage().setTimeouts({ pageLoad: 30_000, script: 10_000 });
    const extensionId = await getExtensionIdByName(driver, 'Rainbow');
    if (!extensionId) throw new Error('Extension not found');
    rootURL += extensionId;
    await importWalletFlow(driver, rootURL, TEST_VARIABLES.EMPTY_WALLET.SECRET);
    // Onboarding opens another tab; activate the test tab so animations run.
    await driver.switchTo().window(await driver.getWindowHandle());
  }, 120_000);

  afterAll(async () => await driver?.quit());

  it('restores a persisted NFT tab to Tokens without exposing an NFT tab', async () => {
    await goToPopup(driver, rootURL);
    await driver.executeAsyncScript((done: () => void) => {
      chrome.storage.local.set(
        {
          'rainbow.zustand.tabNavigation': {
            state: { selectedTab: 'nfts' },
            version: 1,
          },
        },
        done,
      );
    });
    await driver.navigate().refresh();
    await waitUntilElementByTestIdIsPresent({
      id: 'bottom-tab-tokens',
      driver,
    });
    expect(
      await driver.findElements(By.css('[data-testid="bottom-tab-nfts"]')),
    ).toHaveLength(0);
    const selectedTab = await driver.executeAsyncScript(
      (done: (tab: string) => void) => {
        chrome.storage.local.get('rainbow.zustand.tabNavigation', (result) => {
          done(result['rainbow.zustand.tabNavigation'].state.selectedTab);
        });
      },
    );
    expect(selectedTab).toBe('tokens');
  });

  it('redirects an old NFT detail URL to Home', async () => {
    await driver.get(
      `${rootURL}/popup.html#/home/nft-details/0x6171f829e107f70b58d67594c6b62a7d3eb7f23b_8453/297`,
    );
    await driver.wait(
      async () => (await driver.getCurrentUrl()).endsWith('#/home'),
      10_000,
    );
    await waitUntilElementByTestIdIsPresent({
      id: 'bottom-tab-tokens',
      driver,
    });
  });

  it('offers only tokens in the send picker without calling the legacy NFT API', async () => {
    await driver.get(`${rootURL}/popup.html#/send`);
    await typeOnTextInput({
      id: 'to-address-input',
      driver,
      text: '0x0000000000000000000000000000000000000001',
    });
    await waitUntilElementByTestIdIsPresent({
      id: 'to-address-input-display',
      driver,
    });
    await findElementByTestIdAndClick({ id: 'token-input', driver });
    expect(
      await driver.findElements(By.xpath("//*[text()='NFTs']")),
    ).toHaveLength(0);
    const legacyRequests = await driver.executeScript(
      () =>
        performance
          .getEntriesByType('resource')
          .filter(({ name }) => name.includes('nftp.rainbow.me')).length,
    );
    expect(legacyRequests).toBe(0);
  });
});
