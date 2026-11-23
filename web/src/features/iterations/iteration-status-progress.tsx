import { cn } from 'cn';
import {
  Clock,
  CodeXml,
  FlaskConical,
  MoveRight,
  PackageCheck,
  Rocket,
  type LucideIcon,
} from 'lucide-react';
import { iterationStatusLabels } from './format';
import { iterationStatusValues, type IterationStatus } from './schemas';

const iterationPhaseIcons = {
  not_started: Clock,
  in_development: CodeXml,
  in_testing: FlaskConical,
  pending_release: PackageCheck,
  published: Rocket,
} satisfies Record<IterationStatus, LucideIcon>;

/** 展示迭代的五态进度；只读，不承载操作。 */
export function IterationStatusProgress({ status }: { status: IterationStatus }) {
  const currentIndex = iterationStatusValues.indexOf(status);
  return (
    <ol
      aria-label="迭代状态进度"
      className="grid grid-cols-[auto_repeat(4,minmax(0,1fr)_auto)] items-center rounded-full bg-primary/5 px-4 py-2 @xl/iteration-progress:px-6"
    >
      {iterationStatusValues.map((phase, index) => {
        const completed = index < currentIndex;
        const current = index === currentIndex;
        const hasNext = index < iterationStatusValues.length - 1;
        const Icon = iterationPhaseIcons[phase];
        return (
          <li
            key={phase}
            aria-current={current ? 'step' : undefined}
            className="col-span-2 grid min-w-0 grid-cols-subgrid items-center last:col-span-1"
          >
            <span
              className={cn(
                'flex flex-col items-center gap-0.5 py-0.5 whitespace-nowrap text-xs text-foreground @xl/iteration-progress:flex-row @xl/iteration-progress:gap-1.5 @xl/iteration-progress:text-sm',
                current && 'rounded-full bg-primary px-1 font-semibold text-primary-foreground @xl/iteration-progress:px-2',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'grid size-6 shrink-0 place-items-center',
                  completed && 'text-theme-emphasis',
                  index > currentIndex && 'text-muted-foreground',
                )}
              >
                <Icon className="size-4" />
              </span>
              {iterationStatusLabels[phase]}
            </span>
            {hasNext && (
              <MoveRight
                aria-hidden="true"
                className={cn(
                  'pointer-events-none mt-[7px] size-3.5 self-start justify-self-center @xl/iteration-progress:mt-0 @xl/iteration-progress:size-4 @xl/iteration-progress:self-center',
                  completed ? 'text-theme-emphasis/65' : 'text-muted-foreground/45',
                )}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
