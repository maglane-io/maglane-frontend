import {DecimalPipe} from '@angular/common';
import {Component, computed, DestroyRef, ElementRef, inject, Input, OnChanges, signal, SimpleChanges, viewChild} from '@angular/core';
import {ChartComponent} from '../../../shared/ui/chart.component';
import type {AppChartDefinition} from '../../../shared/ui/chart.component';
import {constrainMapView, INITIAL_MAP_VIEW, MAP_MAX_ZOOM, mapPanKeyStep, MapView, mapWheelZoomFactor, mapZoomKeyFactor, svgMapPoint, zoomMapView} from '../../../shared/map-navigation';
import {WORLD_FEATURES, resolveWorldCountry} from '../../../shared/world-map';
import {CountryShare} from '../../dashboard-data';
import {buildCountryMapChart, CountryMapFeature, CountryMapFrame} from './country-map-chart';

/**
 * Interactive world map for the dashboard's Countries card.
 * Isolated so world-atlas, d3-geo, topojson-client, and @tanstack/charts/geo
 * load in a deferred chunk instead of blocking initial dashboard render.
 */
@Component({
  selector: 'app-country-map-canvas',
  standalone: true,
  imports: [ChartComponent],
  providers: [DecimalPipe],
  template: `
    <div #mapFrame class="map-frame" tabindex="0" role="group" aria-label="Interactive proxy country map"
      aria-description="Drag or use arrow keys to move. Scroll or use plus and minus to zoom; Home resets the view."
      [class.map-frame--dragging]="isMapDragging()"
      (pointerdown)="startMapPan($event)" (pointermove)="moveMapPan($event)" (pointerup)="endMapPan($event)"
      (pointercancel)="endMapPan($event)" (lostpointercapture)="endMapPan($event)"
      (wheel)="onMapWheel($event)" (keydown)="onMapKeyDown($event)">
      <div class="map-controls" role="group" aria-label="Map controls">
        <button type="button" class="dashboard-control map-zoom" aria-label="Zoom out" title="Zoom out"
          [disabled]="!canZoomOut()" (click)="zoomMapBy(1 / 1.25)"><span aria-hidden="true">−</span></button>
        <button type="button" class="dashboard-control map-zoom" aria-label="Zoom in" title="Zoom in"
          [disabled]="!canZoomIn()" (click)="zoomMapBy(1.25)"><span aria-hidden="true">+</span></button>
        <button type="button" class="dashboard-control" [disabled]="!hasChangedMapView()"
          (click)="resetMapView()">Reset view</button>
      </div>
      <app-chart [definition]="mapChart" label="Proxy counts by country" class="map-chart" />
    </div>
  `,
  styles: [`
    :host {
      display: flex;
      flex: 1;
      min-height: 210px;
    }

    .map-frame {
      position: relative;
      min-height: 210px;
      flex: 1;
      overflow: hidden;
      border: 1px solid var(--ui-line-soft);
      border-radius: var(--ui-radius-sm);
      cursor: grab;
      touch-action: none;
      user-select: none;
    }

    .map-frame--dragging { cursor: grabbing; }

    .map-frame:focus-visible {
      outline: 2px solid var(--theme-primary-300);
      outline-offset: 2px;
    }

    .map-controls {
      position: absolute;
      z-index: 2;
      top: 10px;
      right: 10px;
      display: flex;
      gap: 6px;
    }

    .map-zoom {
      width: 30px;
      padding: 0;
      font-size: 16px;
    }

    :host ::ng-deep .map-chart {
      position: absolute;
      inset: 0;
    }

    :host ::ng-deep .map-chart svg {
      display: block;
      width: 100% !important;
      height: 100% !important;
    }

    :host ::ng-deep .map-chart .ts-chart__geo path:hover {
      filter: brightness(1.25);
      stroke: rgba(255, 255, 255, 0.85);
    }
  `],
})
export class CountryMapCanvasComponent implements OnChanges {
  @Input() countries: CountryShare[] = [];

  mapChart: AppChartDefinition = {marks: [], scales: {x: null, y: null}};
  mapFeatures: CountryMapFeature[] = [];
  maxCountryValue = 1;
  readonly mapView = signal<MapView>(INITIAL_MAP_VIEW);
  readonly isMapDragging = signal(false);
  readonly canZoomOut = computed(() => this.mapView().zoom > 1 + 1e-6);
  readonly canZoomIn = computed(() => this.mapView().zoom < MAP_MAX_ZOOM - 1e-6);
  readonly hasChangedMapView = computed(() => this.mapView().zoom !== 1 || this.mapView().pan.some(value => value !== 0));
  private readonly mapFrame = viewChild<ElementRef<HTMLElement>>('mapFrame');
  private mapLayout?: CountryMapFrame;
  private mapDrag?: {pointerId: number; host: HTMLElement; start: [number, number]; pan: [number, number]};
  private readonly decimalPipe: DecimalPipe;

  constructor(decimalPipe: DecimalPipe) {
    this.decimalPipe = decimalPipe;
    inject(DestroyRef).onDestroy(() => this.stopMapDrag());
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['countries']) {
      if (!this.countries.length) this.stopMapDrag();
      this.buildMap();
    }
  }

  startMapPan(event: PointerEvent): void {
    if (this.mapDrag || event.button !== 0 || !event.isPrimary || (event.target as Element).closest('button')) return;
    const point = this.mapPoint(event);
    const host = this.mapFrame()?.nativeElement;
    if (!point || !host || !this.mapLayout) return;
    event.preventDefault();
    host.focus({preventScroll: true});
    this.mapDrag = {pointerId: event.pointerId, host, start: point, pan: constrainMapView(this.mapView(), this.mapLayout).pan};
    host.setPointerCapture(event.pointerId);
    this.isMapDragging.set(true);
    this.refreshMapChart();
  }

  moveMapPan(event: PointerEvent): void {
    if (!this.mapDrag || event.pointerId !== this.mapDrag.pointerId) return;
    const point = this.mapPoint(event);
    if (!point) return;
    this.setMapView({zoom: this.mapView().zoom, pan: [
      this.mapDrag.pan[0] + point[0] - this.mapDrag.start[0],
      this.mapDrag.pan[1] + point[1] - this.mapDrag.start[1],
    ]});
  }

  endMapPan(event: PointerEvent): void {
    if (!this.mapDrag || event.pointerId !== this.mapDrag.pointerId) return;
    if (event.type === 'pointerup') this.moveMapPan(event);
    this.stopMapDrag();
    this.refreshMapChart();
  }

  onMapWheel(event: WheelEvent): void {
    if (!event.deltaY || (event.target as Element).closest('button')) return;
    const point = this.mapPoint(event);
    if (!point || !this.mapLayout) return;
    event.preventDefault();
    event.stopPropagation();
    this.zoomMapBy(mapWheelZoomFactor(event, this.mapLayout.plotHeight), point);
  }

  onMapKeyDown(event: KeyboardEvent): void {
    if ((event.target as Element).closest('button')) return;
    const factor = mapZoomKeyFactor(event);
    const step = mapPanKeyStep(event.key);
    if (event.key === 'Home') {
      event.preventDefault();
      this.resetMapView();
    } else if (factor !== undefined) {
      event.preventDefault();
      this.zoomMapBy(factor);
    } else if (step && this.mapLayout) {
      event.preventDefault();
      const view = this.mapView();
      this.setMapView({zoom: view.zoom, pan: [view.pan[0] + step[0] / this.mapLayout.plotWidth, view.pan[1] + step[1] / this.mapLayout.plotHeight]});
    }
  }

  zoomMapBy(factor: number, anchor?: [number, number]): void {
    if (!this.mapLayout) return;
    const view = this.mapView();
    const next = zoomMapView(view, factor, anchor ?? [0.5, 0.5], 1);
    if (next === view) return;
    this.stopMapDrag();
    this.setMapView(next);
    if (!anchor) this.mapFrame()?.nativeElement.focus({preventScroll: true});
  }

  resetMapView(): void {
    this.stopMapDrag();
    this.setMapView(INITIAL_MAP_VIEW);
    this.mapFrame()?.nativeElement.focus({preventScroll: true});
  }

  private setMapView(view: MapView): void {
    this.mapView.set(this.mapLayout ? constrainMapView(view, this.mapLayout) : view);
    this.refreshMapChart();
  }

  private mapPoint(event: MouseEvent): [number, number] | undefined {
    const svg = this.mapFrame()?.nativeElement.querySelector<SVGSVGElement>('svg');
    if (!svg || !this.mapLayout) return undefined;
    const point = svgMapPoint(svg, event);
    return [(point.x - this.mapLayout.x) / this.mapLayout.plotWidth, (point.y - this.mapLayout.y) / this.mapLayout.plotHeight];
  }

  private stopMapDrag(): void {
    const drag = this.mapDrag;
    this.mapDrag = undefined;
    this.isMapDragging.set(false);
    if (drag?.host.hasPointerCapture(drag.pointerId)) drag.host.releasePointerCapture(drag.pointerId);
  }

  private refreshMapChart(): void {
    this.mapChart = buildCountryMapChart(this.mapFeatures, this.maxCountryValue, value => this.formatNumber(value), {
      view: this.mapView(), dragging: this.isMapDragging(), onFrame: frame => { this.mapLayout = frame; },
    });
  }

  private buildMap(): void {
    const values = new Map<string, number>();
    let maxValue = 0;

    for (const entry of this.countries) {
      const featureMatch = resolveWorldCountry(entry.name);
      if (!featureMatch) {
        continue;
      }

      const key = (featureMatch.properties?.name ?? '').toLowerCase();
      const nextValue = (values.get(key) ?? 0) + entry.value;
      values.set(key, nextValue);
      maxValue = Math.max(maxValue, nextValue);
    }

    this.maxCountryValue = Math.max(maxValue, 1);

    this.mapFeatures = WORLD_FEATURES.map(feature => ({
      ...feature,
      properties: {...feature.properties, value: values.get(feature.properties.name.toLowerCase()) ?? 0},
    }));
    this.refreshMapChart();
  }

  private formatNumber(value: number): string {
    return this.decimalPipe.transform(value, '1.0-0') ?? '0';
  }
}
