import {ComponentFixture, TestBed} from '@angular/core/testing';

import {MaglaneLogoComponent} from './maglane-logo.component';

describe('MaglaneLogoComponent', () => {
  let fixture: ComponentFixture<MaglaneLogoComponent>;

  function render(date: Date): SVGElement {
    jasmine.clock().mockDate(date);
    fixture = TestBed.createComponent(MaglaneLogoComponent);
    fixture.detectChanges();
    return fixture.nativeElement.querySelector('svg');
  }

  beforeEach(() => jasmine.clock().install());
  afterEach(() => jasmine.clock().uninstall());

  it('shows only the bird on ordinary days', () => {
    const svg = render(new Date(2026, 5, 10, 12));

    expect(svg.querySelectorAll('.bird path').length).toBe(4);
    expect(svg.querySelector('[mask]')).toBeNull();
  });

  it('puts the hat on the bird with a gap around it', () => {
    const svg = render(new Date(2026, 11, 24, 12));

    expect(svg.querySelectorAll('.bird path').length).toBeGreaterThan(4);
    expect(svg.querySelector('.bird [mask]')?.getAttribute('mask')).toBe('url(#maglane-logo-gap)');
    expect(svg.querySelector('mask#maglane-logo-gap circle')).not.toBeNull();
  });

  it('flips the bird on April Fools', () => {
    const svg = render(new Date(2027, 3, 1, 12));

    expect(svg.querySelector('.bird')?.parentElement?.getAttribute('transform')).toContain('scale(1 -1)');
  });

  it('returns to the normal logo in a tab left open past the event', () => {
    const svg = render(new Date(2026, 11, 26, 12));

    jasmine.clock().mockDate(new Date(2026, 11, 27, 12));
    document.dispatchEvent(new Event('visibilitychange'));
    fixture.detectChanges();

    expect(svg.querySelectorAll('.bird path').length).toBe(4);
  });
});
