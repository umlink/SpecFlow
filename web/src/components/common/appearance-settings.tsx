import { useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import { PriorityBadge } from '@/components/business/priority-badge';
import { StatusBadge } from '@/components/business/status-badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  applyBorderDepth,
  applyTheme,
  borderDepthPresets,
  DEFAULT_BORDER_DEPTH,
  DEFAULT_THEME,
  readBorderDepth,
  readTheme,
  saveBorderDepth,
  saveTheme,
  themePresets,
} from '@/lib/appearance';
import type { BorderDepth, ThemeName } from '@/lib/appearance';

export function AppearanceSettings({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [theme, setTheme] = useState(readTheme);
  const [borderDepth, setBorderDepth] = useState(readBorderDepth);
  const [feedback, setFeedback] = useState('');
  function changeTheme(next: ThemeName) {
    setTheme(next);
    applyTheme(next);
    setFeedback(
      saveTheme(next)
        ? '已保存到当前浏览器'
        : '本次已应用，但浏览器未允许保存，刷新后可能恢复之前的外观。',
    );
  }
  function changeBorderDepth(next: BorderDepth) {
    setBorderDepth(next);
    applyBorderDepth(next);
    setFeedback(
      saveBorderDepth(next)
        ? '已保存到当前浏览器'
        : '本次已应用，但浏览器未允许保存，刷新后可能恢复之前的外观。',
    );
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent contentClassName="gap-3" className="max-h-[calc(100svh-2rem)] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>外观设置</DialogTitle>
          <DialogDescription>
            使用 shadcn/ui 官方主题色，默认黑色 Neutral。即时生效，仅保存在当前浏览器。
          </DialogDescription>
        </DialogHeader>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-3 text-sm font-medium">主题色</legend>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
            {themePresets.map((preset) => (
              <Button
                key={preset.name}
                type="button"
                variant="outline"
                className="h-auto min-w-0 flex-col gap-1 px-1 py-1.5"
                aria-label={`${preset.label}主题`}
                aria-pressed={theme === preset.name}
                onClick={() => changeTheme(preset.name)}
              >
                <span
                  className="flex size-5 items-center justify-center rounded-full"
                  style={{
                    backgroundColor: preset.primary,
                    color: preset.foreground,
                  }}
                >
                  {theme === preset.name && <Check className="size-4" aria-hidden="true" />}
                </span>
                <span className="text-xs">{preset.label}</span>
              </Button>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium">边框深度</p>
          <div role="group" aria-label="边框深度" className="flex gap-2">
            {borderDepthPresets.map((preset) => (
              <Button
                key={preset.name}
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={borderDepth === preset.name}
                onClick={() => changeBorderDepth(preset.name)}
              >
                {preset.label}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            对应 shadcn 中性色阶：较浅 gray-200、标准 gray-300（默认）、较深 gray-400；同时作用于
            边框、输入框与侧栏边框。
          </p>
        </div>
        <p className="text-xs leading-5 text-muted-foreground">
          按钮底色与文字色采用官网配对；Yellow、Lime 等浅底主题使用官方深色文字。
        </p>
        <div className="flex items-center gap-2" aria-label="主题按钮预览">
          <Button type="button" data-theme-preview="primary">
            主按钮预览
          </Button>
          <Button type="button" variant="outline">
            次按钮预览
          </Button>
        </div>
        <div className="flex flex-col gap-3 rounded-lg border p-3">
          <p className="text-xs text-muted-foreground">状态色保持固定含义，不随主题色改变</p>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status="in_progress" />
            <StatusBadge status="blocked" />
            <StatusBadge status="done" />
            <PriorityBadge priority="P0" />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              changeTheme(DEFAULT_THEME);
              changeBorderDepth(DEFAULT_BORDER_DEPTH);
            }}
          >
            <RotateCcw data-icon="inline-start" aria-hidden="true" />
            恢复默认
          </Button>
          <p role="status" className="text-xs text-muted-foreground">
            {feedback}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
