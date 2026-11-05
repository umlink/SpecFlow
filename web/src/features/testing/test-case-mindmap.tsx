import { useState } from 'react';
import { Link } from 'react-router';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { paths } from '@/lib/paths';
import type { TestCaseMap } from './schemas';

export function TestCaseMindmap({
  tenantId,
  projectId,
  map,
}: {
  tenantId: string;
  projectId: string;
  map: TestCaseMap;
}) {
  const [scale, setScale] = useState(1);
  const [gapsOpen, setGapsOpen] = useState(true);
  return (
    <Card variant="section">
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-3 text-base">
          <span>覆盖思维导图</span>
          <div className="flex items-center gap-1">
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="缩小导图"
              onClick={() => setScale((value) => Math.max(0.7, value - 0.1))}
            >
              <Minus />
            </Button>
            <span className="w-12 text-center text-xs text-muted-foreground">
              {Math.round(scale * 100)}%
            </span>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="放大导图"
              onClick={() => setScale((value) => Math.min(1.5, value + 0.1))}
            >
              <Plus />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="重置导图"
              onClick={() => setScale(1)}
            >
              <RotateCcw />
            </Button>
          </div>
          <Badge variant="secondary">
            依据 {map.basisPoints} · 缺口 {map.coverageGaps.length}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <div
          className="min-w-[760px] origin-top-left py-3 transition-transform"
          style={{ transform: `scale(${scale})` }}
        >
          <div className="flex items-start gap-6">
            <div className="flex min-h-32 w-52 items-center justify-center rounded-xl border-2 border-primary/30 bg-primary/5 p-4 text-center font-medium">
              当前需求
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-4">
              {map.coverageGaps.length > 0 && (
                <section className="rounded-xl border border-dashed border-amber-500/50 bg-amber-500/5 p-4">
                  <button
                    type="button"
                    className="mb-2 font-medium"
                    onClick={() => setGapsOpen((value) => !value)}
                    aria-expanded={gapsOpen}
                  >
                    覆盖缺口 {gapsOpen ? '收起' : '展开'}
                  </button>
                  {gapsOpen && (
                    <ul className="flex flex-col gap-2 text-sm text-muted-foreground">
                      {map.coverageGaps.map((gap) => (
                        <li key={gap.pointId}>
                          <span className="font-mono">{gap.pointId}</span> · {gap.quote}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
              <section className="grid gap-3 md:grid-cols-2">
                {map.nodes.map((node) => (
                  <Link
                    key={node.caseId}
                    to={`${paths.project(tenantId, projectId)}/test-cases?caseId=${encodeURIComponent(node.caseId)}`}
                    className="rounded-xl border bg-card p-3 transition-colors hover:border-primary/50 hover:bg-muted/40"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium">{node.title}</span>
                      {node.unmapped && <Badge variant="secondary">待映射</Badge>}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
                      <span>人工：{node.humanStatus ?? '未执行'}</span>
                      <span>AI：{node.aiStatus ?? '未执行'}</span>
                      {node.openClarifications > 0 && (
                        <Badge variant="destructive">不明确 {node.openClarifications}</Badge>
                      )}
                    </div>
                  </Link>
                ))}
              </section>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
