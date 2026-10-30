import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mockApi } from './support/api-fixture.js';

async function buttonContrast(page: Page): Promise<number> {
  return page.evaluate<number>(`(() => {
    const element = document.querySelector('[data-theme-preview="primary"]');
    if (!element) throw new Error('Theme preview unavailable');
    const style = getComputedStyle(element);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Canvas color conversion unavailable');
    const luminance = (color) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const rgb = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
      return rgb.map(value => { const normalized = value / 255; return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4; }).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
    };
    const background = luminance(style.backgroundColor);
    const foreground = luminance(style.color);
    return (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05);
  })()`);
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
]) {
  test(`official themes preserve contrast and persistence at ${viewport.width}px`, async ({
    page,
  }, testInfo) => {
    // 官方主题扩到 24 个后，1440px 需逐个校验对比度，接近默认 30s 超时，标记为慢用例（3 倍超时）。
    test.slow();
    await page.setViewportSize(viewport);
    await mockApi(page);
    await page.goto('/login');
    await page.getByLabel('邮箱或用户名', { exact: true }).fill('member');
    await page.getByLabel('密码', { exact: true }).fill('correct-password');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('button', { name: /星河研发团队/ }).click();
    await expect(page.getByRole('heading', { name: '你好，林沐' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'neutral');
    await page.getByRole('button', { name: '账号与组织' }).click();
    await page.getByRole('menuitem', { name: '外观设置' }).click();
    const dialog = page.getByRole('dialog');
    await expect(page.getByRole('button', { name: 'Neutral主题' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(dialog.locator('fieldset button')).toHaveCount(24);
    const done = dialog.locator('[data-status="done"]');
    await expect(done).toHaveCSS('background-color', 'rgb(238, 251, 245)');
    const preview = page.getByRole('button', { name: '主按钮预览', exact: true });
    if (viewport.width === 1440) {
      const labels = await dialog.locator('fieldset button').allTextContents();
      for (const label of labels) {
        const choice = page.getByRole('button', { name: `${label}主题`, exact: true });
        await choice.click();
        const pair = await page.evaluate<{ background: string; foreground: string }>(`(() => {
          const element = document.querySelector('fieldset button[aria-pressed="true"] span');
          if (!element) throw new Error('Selected theme unavailable');
          return { background: getComputedStyle(element).backgroundColor, foreground: getComputedStyle(element).color };
        })()`);
        await expect(preview).toHaveCSS('background-color', pair.background);
        await expect(preview).toHaveCSS('color', pair.foreground);
        expect(await buttonContrast(page), label).toBeGreaterThanOrEqual(4.5);
        const hoverBackground = await page.evaluate<string>(`(() => {
          const probe = document.createElement('span');
          probe.style.backgroundColor = 'var(--primary-hover)';
          document.body.append(probe);
          const color = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return color;
        })()`);
        await preview.hover();
        await expect(preview).toHaveCSS('background-color', hoverBackground);
        expect(await buttonContrast(page), `${label} hover`).toBeGreaterThanOrEqual(4.5);
      }
    }
    await page.getByRole('button', { name: 'Blue主题', exact: true }).click();
    await expect(done).toHaveCSS('background-color', 'rgb(238, 251, 245)');
    await expect(page.getByRole('status')).toContainText('已保存到当前浏览器');
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'blue');
    await page.getByRole('button', { name: '账号与组织' }).click();
    await page.getByRole('menuitem', { name: '外观设置' }).click();
    await expect(page.getByRole('button', { name: 'Blue主题' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByRole('button', { name: '恢复默认' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'neutral');
    await expect(preview).toHaveCSS('background-color', 'oklch(0.205 0 0)');
    await page.screenshot({ path: testInfo.outputPath('official-themes.png') });
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(await page.evaluate<boolean>('document.documentElement.scrollWidth <= innerWidth')).toBe(
      true,
    );
  });
}
