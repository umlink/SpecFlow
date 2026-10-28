const task = await taskSpace('AIFlow-key-pages-20261028');
console.log({ spaceId: task.spaceId });
const page = task.page('p1');
await page.goto('http://127.0.0.1:5173/design-preview/workbench');
console.log(await page.snapshot());
