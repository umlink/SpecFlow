const task = await taskSpace(3);
const page = task.page('p1');
await page.waitForSelector('loc=css:.pv-page-heading h1', { state: 'visible' });
await page.cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
console.log(await page.snapshot());
console.log(await page.screenshot({ path: 'D:/yycode/WktlineAIFlow/docs/prototype/web/design/workbench-1440.png' }));
