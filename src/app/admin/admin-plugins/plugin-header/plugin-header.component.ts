import {Component, computed, input} from '@angular/core';
import {RouterLink} from '@angular/router';
import {PluginId, PLUGINS} from '../plugins';

/** Top of every plugin page: the way back, and which plugin this is. */
@Component({
  selector: 'app-plugin-header',
  imports: [RouterLink],
  template: `
    <a class="plugin-back" routerLink="/plugins"
      ><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2.5 4 6l3.5 3.5" /></svg>Plugins</a
    >
    <header class="settings-context">
      <div class="plugin-identity">
        <span class="plugin-logo"><img [src]="definition().logo" alt="" /></span>
        <div>
          <h1>{{ definition().name }}</h1>
          <p>{{ definition().purpose }}</p>
        </div>
      </div>
    </header>
  `,
  styleUrl: './plugin-header.component.scss',
})
export class PluginHeaderComponent {
  readonly plugin = input.required<PluginId>();
  protected readonly definition = computed(() => PLUGINS.find(plugin => plugin.id === this.plugin())!);
}
