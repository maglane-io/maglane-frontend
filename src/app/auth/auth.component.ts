import {HlmCardImports} from '@spartan-ng/helm/card';
import {Component, Input, ViewEncapsulation} from '@angular/core';
import {RouterLink} from '@angular/router';
import {MaglaneLogoComponent} from '../ui-elements/maglane-logo/maglane-logo.component';

@Component({
  selector: 'app-auth',
  standalone: true,
  imports: [HlmCardImports, RouterLink, MaglaneLogoComponent],
  templateUrl: './auth.component.html',
  styleUrl: './auth.component.scss',
  encapsulation: ViewEncapsulation.None,
})
export class AuthComponent {
  @Input({required: true}) title = '';
}
