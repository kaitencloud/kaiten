import { render } from '@testing-library/react';
import { describe, expect, it } from 'vite-plus/test';
import { UsageMeter } from '../components/usage-meter';

const segment = (container: HTMLElement, name: string) =>
  container.querySelector<HTMLElement>(`[data-segment="${name}"]`);
const percent = (value: string | undefined) => Number.parseFloat(value ?? '');

describe('UsageMeter', () => {
  it('puts the dashed warning at 64% of a 1,250 ceiling, and the grant at 80%', () => {
    const { container } = render(<UsageMeter threshold={1000} value={900} limitCapExceededOveragePercent={25} warningThresholdPercent={80} />);
    expect(segment(container, 'warning')?.style.left).toBe('64%');
    expect(segment(container, 'warning')).toHaveClass('border-dashed');
    expect(segment(container, 'grant')?.style.left).toBe('calc(80% - 0.5px)');
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });
  it.each([undefined, 0])('preserves the existing meter without a warning (%s)', (warningThresholdPercent) => {
    const { container } = render(<UsageMeter threshold={1000} value={900} warningThresholdPercent={warningThresholdPercent} />);
    expect(segment(container, 'warning')).toBeNull();
  });
  it('has no marks when unlimited, even with a warning', () => {
    expect(render(<UsageMeter threshold={-1} value={900} warningThresholdPercent={80} />).container.firstChild).toBeNull();
  });
  it.each([0, 1])('draws no warning on a zero grant with %s used', (value) => {
    const { container } = render(<UsageMeter threshold={0} value={value} warningThresholdPercent={80} />);
    expect(segment(container, 'warning')).toBeNull();
    expect(container.firstElementChild).toHaveAttribute('data-status', value === 0 ? 'AT_LIMIT' : 'OVER_LIMIT');
  });
  it('ends the track at a hard limit, with no tick for the grant', () => {
    const { container } = render(<UsageMeter threshold={250} value={250} />);

    expect(container.firstElementChild).toHaveAttribute(
      'data-status',
      'AT_LIMIT',
    );
    expect(segment(container, 'band')).toBeNull();
    expect(percent(segment(container, 'contract')?.style.width)).toBe(100);
    expect(segment(container, 'contract')).toHaveClass('bg-destructive');
    expect(segment(container, 'grant')).toBeNull();
  });

  it('draws the tolerated overage after the grant, even while unused', () => {
    const { container } = render(
      <UsageMeter
        limitCapExceededOveragePercent={20}
        threshold={250}
        value={100}
      />,
    );

    expect(container.firstElementChild).toHaveAttribute(
      'data-status',
      'HEALTHY',
    );
    expect(percent(segment(container, 'band')?.style.left)).toBeCloseTo(
      83.33,
      1,
    );
    expect(segment(container, 'grant')?.style.left).toMatch(/^calc\(83\.33/);
    expect(percent(segment(container, 'contract')?.style.width)).toBeCloseTo(
      33.33,
      1,
    );
    expect(segment(container, 'allowance')).toBeNull();
  });

  it('fills the band in the alert colour once usage passes the grant', () => {
    const { container } = render(
      <UsageMeter
        limitCapExceededOveragePercent={20}
        threshold={250}
        value={274}
      />,
    );

    expect(container.firstElementChild).toHaveAttribute(
      'data-status',
      'IN_ALLOWANCE',
    );
    expect(segment(container, 'contract')).toHaveClass('bg-success');
    expect(percent(segment(container, 'contract')?.style.width)).toBeCloseTo(
      83.33,
      1,
    );
    expect(segment(container, 'allowance')).toHaveClass('bg-warning');
    expect(percent(segment(container, 'allowance')?.style.left)).toBeCloseTo(
      83.33,
      1,
    );
    expect(percent(segment(container, 'allowance')?.style.width)).toBeCloseTo(
      8,
      1,
    );
  });

  it('fills the whole track in red past the wall', () => {
    const { container } = render(
      <UsageMeter
        limitCapExceededOveragePercent={20}
        threshold={250}
        value={312}
      />,
    );

    expect(container.firstElementChild).toHaveAttribute(
      'data-status',
      'OVER_LIMIT',
    );
    expect(segment(container, 'contract')).toHaveClass('bg-destructive');
    expect(segment(container, 'allowance')).toHaveClass('bg-destructive');
    expect(
      percent(segment(container, 'contract')?.style.width) +
        percent(segment(container, 'allowance')?.style.width),
    ).toBeCloseTo(100, 5);
  });

  it('draws nothing without a ceiling', () => {
    expect(
      render(
        <UsageMeter
          limitCapExceededOveragePercent={-1}
          threshold={-1}
          value={1840}
        />,
      ).container.firstChild,
    ).toBeNull();
    expect(
      render(<UsageMeter threshold={null} value={12} />).container.firstChild,
    ).toBeNull();
  });

  it('reads a grant of nothing as full from the first unit', () => {
    const { container } = render(<UsageMeter threshold={0} value={1} />);

    expect(container.firstElementChild).toHaveAttribute(
      'data-status',
      'OVER_LIMIT',
    );
    expect(percent(segment(container, 'contract')?.style.width)).toBe(100);
  });

  it('draws no allowance on a grant of nothing, whatever its percentage', () => {
    const { container } = render(
      <UsageMeter limitCapExceededOveragePercent={20} threshold={0} value={1} />,
    );

    expect(container.firstElementChild).toHaveAttribute(
      'data-status',
      'OVER_LIMIT',
    );
    expect(segment(container, 'band')).toBeNull();
    expect(segment(container, 'grant')).toBeNull();
    expect(segment(container, 'allowance')).toBeNull();
    expect(percent(segment(container, 'contract')?.style.width)).toBe(100);
  });
});
