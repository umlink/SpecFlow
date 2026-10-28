const task = await taskSpace(3);
const page = task.page('p1');
console.log(await page.info());
console.log(await page.evaluate(() => ({ ready: document.readyState, width: innerWidth, height: innerHeight, fonts: document.fonts.status, scrollWidth: document.body.scrollWidth, heading: document.querySelector('h1')?.textContent })));
await page.cdp('Page.bringToFront');
const result = await page.cdp('Page.captureScreenshot', { format: 'png', fromSurface: false, captureBeyondViewport: false });
const fs = await import('node:fs/promises');
await fs.writeFile('D:/yycode/WktlineAIFlow/docs/prototype/web/design/workbench-1440.png', Buffer.from(result.data, 'base64'));
console.log('Saved workbench screenshot');
