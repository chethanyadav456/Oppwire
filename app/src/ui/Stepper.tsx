import { Icon } from './Icon';
import type { StepperProps } from './types';

export function Stepper({ steps, current = 0 }: StepperProps) {
  return (
    <ol className="ow-stepper">
      {steps.map((s, i) => {
        const state = i < current ? 'done' : i === current ? 'current' : 'todo';
        return (
          <li key={s} className={`ow-step ow-step--${state}`} aria-current={state === 'current' ? 'step' : undefined}>
            <span className="ow-step__mark" aria-hidden="true">{state === 'done' ? <Icon name="check" size={12} strokeWidth={2.5} /> : i + 1}</span>
            <span className="ow-sr">{`Step ${i + 1} of ${steps.length}, ${state === 'done' ? 'completed' : state === 'current' ? 'current' : 'upcoming'}: `}</span>
            <span className="ow-step__label">{s}</span>
            {i < steps.length - 1 ? <span className="ow-step__line" aria-hidden="true" /> : null}
          </li>
        );
      })}
    </ol>
  );
}
