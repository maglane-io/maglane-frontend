import { ComponentFixture, DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import {By} from '@angular/platform-browser';
import {provideRouter} from '@angular/router';
import {createChartScene} from '@tanstack/charts';
import {buildCountryMapProjection} from './country-map-chart';
import {CountryMapCanvasComponent} from './country-map-canvas.component';

import { ProxiesPerCountryCardComponent } from './proxies-per-country-card.component';

describe('ProxiesPerCountryCardComponent', () => {
  let component: ProxiesPerCountryCardComponent;
  let fixture: ComponentFixture<ProxiesPerCountryCardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      deferBlockBehavior: DeferBlockBehavior.Manual,
      imports: [ProxiesPerCountryCardComponent],
      providers: [provideRouter([])]
    })
    .compileComponents();

    fixture = TestBed.createComponent(ProxiesPerCountryCardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  function mapCanvas(): CountryMapCanvasComponent {
    return fixture.debugElement.query(By.directive(CountryMapCanvasComponent)).componentInstance as CountryMapCanvasComponent;
  }

  async function completeMapDefer() {
    fixture.detectChanges();
    const deferBlocks = await fixture.getDeferBlocks();
    if (deferBlocks.length > 0) {
      await deferBlocks[0].render(DeferBlockState.Complete);
    }
    fixture.detectChanges();
  }

  async function render() {
    fixture.detectChanges();
    for (let frame = 0; frame < 4; frame++) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    }
    await fixture.whenStable();
  }

  async function openMap() {
    fixture.nativeElement.style.width = '600px';
    fixture.componentRef.setInput('countries', [
      {name: 'USA', percentage: 80, value: 1200},
      {name: 'Germany', percentage: 20, value: 300},
    ]);
    await completeMapDefer();
    await render();
    const host = fixture.nativeElement.querySelector('.map-frame') as HTMLElement;
    const svg = host.querySelector('svg') as SVGSVGElement;
    const canvas = mapCanvas();
    const chart = canvas.mapChart;
    if (!('marks' in chart)) throw new Error('Expected country map chart');
    const bounds = createChartScene(chart, {
      width: svg.viewBox.baseVal.width, height: svg.viewBox.baseVal.height,
    }).chart;
    return {host, svg, bounds, canvas};
  }

  function mockPointerCapture(host: HTMLElement, svg: SVGSVGElement) {
    let captured = false;
    const capture = spyOn(host, 'setPointerCapture').and.callFake(() => { captured = true; });
    const release = spyOn(host, 'releasePointerCapture').and.callFake(() => { captured = false; });
    spyOn(host, 'hasPointerCapture').and.callFake(() => captured);
    spyOn(svg, 'getScreenCTM').and.returnValue(new DOMMatrix([0.5, 0, 0, 0.5, 10, 20]));
    return {capture, release};
  }

  function pointer(target: Element, type: string, options: PointerEventInit = {}) {
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 7, isPrimary: true, button: 0,
      clientX: 100, clientY: 80, ...options,
    }));
    fixture.detectChanges();
  }

  function press(target: Element, key: string) {
    const event = new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true});
    target.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  }

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should resolve the Saint Lucia flag from common labels', () => {
    expect(component.countryFlag('Saint Lucia')).toBe('🇱🇨');
    expect(component.countryFlag('St. Lucia')).toBe('🇱🇨');
  });

  it('should resolve the DRC flag from the parenthesized Congo label', () => {
    expect(component.countryFlag('Congo (DRC)')).toBe('🇨🇩');
  });

  it('joins aliases to the same map feature and retains unknown countries in the list', async () => {
    fixture.componentRef.setInput('countries', [
      {name: 'USA', percentage: 25, value: 10},
      {name: 'United States', percentage: 50, value: 20},
      {name: 'Unknown', percentage: 25, value: 10},
    ]);
    await completeMapDefer();
    const canvas = mapCanvas();
    expect(canvas.mapFeatures.find(feature => feature.properties.name === 'United States of America')?.properties.value).toBe(30);
    expect(canvas.maxCountryValue).toBe(30);
    expect(canvas.mapFeatures.some(feature => feature.properties.name === 'Antarctica')).toBeFalse();
    expect(fixture.nativeElement.querySelector('.country-list').textContent).toContain('Unknown');
    expect(fixture.nativeElement.querySelector('tanstack-chart')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('canvas')).toBeNull();
  });

  it('zooms with the controls and resets the view while retaining country counts', async () => {
    const {host, svg, canvas} = await openMap();
    const zoomIn = host.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!;
    const zoomOut = host.querySelector<HTMLButtonElement>('[aria-label="Zoom out"]')!;
    const reset = host.querySelector<HTMLButtonElement>('.map-controls button:last-child')!;
    const initialPaths = [...svg.querySelectorAll('path')].map(path => path.getAttribute('d')).join();
    const features = canvas.mapFeatures;
    expect(zoomOut.disabled).toBeTrue();
    expect(reset.disabled).toBeTrue();
    zoomIn.click();
    await render();
    expect(canvas.mapView().zoom).toBe(1.25);
    expect(zoomOut.disabled).toBeFalse();
    expect(reset.disabled).toBeFalse();
    expect([...host.querySelectorAll('svg path')].map(path => path.getAttribute('d')).join()).not.toBe(initialPaths);
    expect(canvas.mapFeatures).toBe(features);
    expect(document.activeElement).toBe(host);
    reset.click();
    await render();
    expect(canvas.mapView()).toEqual({zoom: 1, pan: [0, 0]});
    expect(zoomOut.disabled).toBeTrue();
    expect(reset.disabled).toBeTrue();
  });

  for (const pointerType of ['mouse', 'touch']) {
    it(`pans with a ${pointerType} drag at the rendered SVG scale and restores hover afterward`, async () => {
      const {host, svg, bounds, canvas} = await openMap();
      const {capture, release} = mockPointerCapture(host, svg);
      pointer(svg, 'pointerdown', {pointerType});
      expect(capture).toHaveBeenCalledWith(7);
      expect(host.classList.contains('map-frame--dragging')).toBeTrue();
      expect(canvas.mapChart.pointer).toBeFalse();
      pointer(host, 'pointermove', {clientX: 120, pointerType});
      await render();
      expect(canvas.mapView().pan[0]).toBeCloseTo(40 / bounds.width, 5);
      expect(host.querySelector('svg')).toBe(svg);
      pointer(host, 'pointerup', {clientX: 125, pointerType});
      expect(canvas.mapView().pan[0]).toBeCloseTo(50 / bounds.width, 5);
      expect(release).toHaveBeenCalledWith(7);
      expect(canvas.mapChart.pointer).toBeTrue();
      expect(canvas.isMapDragging()).toBeFalse();
    });
  }

  it('ignores map controls, secondary pointers, and unrelated moves during a drag', async () => {
    const {host, svg, canvas} = await openMap();
    const {capture, release} = mockPointerCapture(host, svg);
    pointer(host.querySelector('[aria-label="Zoom in"]')!, 'pointerdown');
    pointer(svg, 'pointerdown', {button: 2});
    pointer(svg, 'pointerdown', {isPrimary: false});
    expect(capture).not.toHaveBeenCalled();
    pointer(svg, 'pointerdown');
    pointer(host, 'pointermove', {pointerId: 8, clientX: 140});
    pointer(host, 'pointerup', {pointerId: 8});
    expect(canvas.mapView().pan).toEqual([0, 0]);
    expect(release).not.toHaveBeenCalled();
    pointer(host, 'pointercancel');
    expect(release).toHaveBeenCalledWith(7);
    expect(canvas.mapChart.pointer).toBeTrue();
  });

  it('zooms at the pointer location and clamps zoom to the whole world and close views', async () => {
    const {host, svg, bounds, canvas} = await openMap();
    mockPointerCapture(host, svg);
    const point: [number, number] = [220, 140];
    const before = buildCountryMapProjection(canvas.mapFeatures, bounds, canvas.mapView()).projection.invert!(point)!;
    const wheel = (deltaY: number) => {
      const event = new WheelEvent('wheel', {bubbles: true, cancelable: true, clientX: 120, clientY: 90, deltaY});
      host.dispatchEvent(event);
      fixture.detectChanges();
      return event;
    };
    expect(wheel(-100).defaultPrevented).toBeTrue();
    const after = buildCountryMapProjection(canvas.mapFeatures, bounds, canvas.mapView()).projection.invert!(point)!;
    expect(after[0]).toBeCloseTo(before[0], 5);
    expect(after[1]).toBeCloseTo(before[1], 5);
    for (let index = 0; index < 3; index++) wheel(-1000);
    expect(canvas.mapView().zoom).toBe(8);
    expect(host.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!.disabled).toBeTrue();
    for (let index = 0; index < 3; index++) wheel(1000);
    expect(canvas.mapView().zoom).toBe(1);
    expect(host.querySelector<HTMLButtonElement>('[aria-label="Zoom out"]')!.disabled).toBeTrue();
    expect(wheel(0).defaultPrevented).toBeFalse();
  });

  it('supports keyboard panning, zooming, and reset without intercepting control keystrokes', async () => {
    const {host, bounds, canvas} = await openMap();
    expect(press(host, '+').defaultPrevented).toBeTrue();
    expect(canvas.mapView().zoom).toBe(1.25);
    const pan = canvas.mapView().pan;
    expect(press(host, 'ArrowRight').defaultPrevented).toBeTrue();
    press(host, 'ArrowDown');
    expect(canvas.mapView().pan[0]).toBeCloseTo(pan[0] - 32 / bounds.width, 5);
    expect(canvas.mapView().pan[1]).toBeCloseTo(pan[1] - 32 / bounds.height, 5);
    expect(press(host.querySelector('[aria-label="Zoom in"]')!, 'ArrowRight').defaultPrevented).toBeFalse();
    expect(press(host, 'Enter').defaultPrevented).toBeFalse();
    expect(press(host, 'Home').defaultPrevented).toBeTrue();
    expect(canvas.mapView()).toEqual({zoom: 1, pan: [0, 0]});
  });

  it('preserves the view across refreshed counts', async () => {
    const {canvas} = await openMap();
    canvas.zoomMapBy(2);
    fixture.componentRef.setInput('countries', [{name: 'Germany', percentage: 100, value: 500}]);
    await render();
    expect(canvas.mapView().zoom).toBe(2);
    expect(canvas.mapFeatures.find(feature => feature.properties.name === 'Germany')?.properties.value).toBe(500);
  });

  it('lists the largest countries, linked to their proxies, and the rest in a dialog', () => {
    const countries = ['Unknown', ...'ABCDEFGHI'].map((name, index) => ({name, value: 20 - index, percentage: 5}));
    fixture.componentRef.setInput('countries', countries);
    fixture.detectChanges();
    const rows = fixture.nativeElement.querySelectorAll('.country-row') as NodeListOf<HTMLAnchorElement>;
    expect(rows.length).toBe(component.listLimit);
    expect(rows[0].getAttribute('href')).toBe('/proxies?state=active&status=alive&country=N%2FA&country=Unknown&country=UNK');
    expect(rows[1].getAttribute('href')).toBe('/proxies?state=active&status=alive&country=A');
    expect(fixture.nativeElement.querySelector('.dashboard-card__link').textContent).toContain('View all 10');
    component.searchTerm.set('unk');
    expect(component.filteredCountries().map(country => country.name)).toEqual(['Unknown']);
  });

  it('has no links while the proxy list hides alive proxies, and marks earlier results', () => {
    fixture.componentRef.setInput('countries', [{name: 'Germany', value: 3, percentage: 100}]);
    fixture.componentRef.setInput('healthCurrent', false);
    fixture.componentRef.setInput('healthOutdated', true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('a')).toBeNull();
    expect(fixture.nativeElement.querySelector('.country-row').textContent).toContain('Germany');
    expect(fixture.nativeElement.querySelector('h2').textContent).toMatch(/Alive proxies by country\s+Previous results/);
  });

  it('counts active proxies for an older backend', () => {
    fixture.componentRef.setInput('countries', [{name: 'Germany', value: 3, percentage: 100}]);
    fixture.componentRef.setInput('alive', false);
    fixture.componentRef.setInput('healthCurrent', false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('h2').textContent.trim()).toBe('Active proxies by country');
    expect(fixture.nativeElement.querySelector('a').getAttribute('href')).toBe('/proxies?state=active&country=Germany');
  });

  it('tells missing counts from no alive proxies', () => {
    fixture.componentRef.setInput('countries', null);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Not available yet.');
    fixture.componentRef.setInput('countries', []);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Not available yet.');
  });

  it('releases pointer capture when the map disappears or the card is destroyed', async () => {
    const {host, svg} = await openMap();
    const {release} = mockPointerCapture(host, svg);
    pointer(svg, 'pointerdown');
    fixture.componentRef.setInput('countries', []);
    await render();
    expect(release).toHaveBeenCalledWith(7);
    expect(fixture.nativeElement.querySelector('.map-frame')).toBeNull();
    const reopened = await openMap();
    const nextCapture = mockPointerCapture(reopened.host, reopened.svg);
    pointer(reopened.svg, 'pointerdown');
    fixture.destroy();
    expect(nextCapture.release).toHaveBeenCalledWith(7);
  });
});
