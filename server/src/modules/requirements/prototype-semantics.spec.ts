import { describe, expect, it } from 'vitest';
import { prototypeSemantics } from './prototype-semantics.js';

describe('static prototype semantics', () => {
  it('extracts labels, controls and entities without running scripts or including resource addresses', () => {
    const text = prototypeSemantics(
      '<h1>创建需求</h1><label>名称 &amp; 编码<input required placeholder="填写名称"></label><select><option>普通</option></select><button onclick="fetch(\'https://secret.test\')">保存</button><script>DO_NOT_EXECUTE()</script><style>.secret{}</style><img src="https://private.test/token"><iframe src="https://private.test">inner</iframe>',
    );
    expect(text).toContain('名称 & 编码');
    expect(text).toContain('required=true');
    expect(text).toContain('普通');
    expect(text).toContain('保存');
    expect(text).not.toMatch(/fetch|secret|private|DO_NOT_EXECUTE|inner/);
  });
  it('omits hidden or password controls and hidden subtrees', () => {
    const text = prototypeSemantics(
      '<input type="hidden" value="token"><input type="password" value="password"><section hidden>hidden-data</section><p aria-hidden="true">also-hidden</p><textarea aria-label="备注" disabled></textarea>',
    );
    expect(text).not.toMatch(/token|password|hidden-data|also-hidden/);
    expect(text).toContain('aria-label=备注');
    expect(text).toContain('disabled=true');
  });
});
