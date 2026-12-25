import { Directive } from '@angular/core';
import { BrnPopover } from '@spartan-ng/brain/popover';
import { APP_OVERLAY_PROVIDERS } from '../../../../shared/ui/no-popover-overlay';

@Directive({
	selector: '[hlmPopover],hlm-popover',
	providers: [APP_OVERLAY_PROVIDERS],
	hostDirectives: [
		{
			directive: BrnPopover,
			inputs: [
				'align',
				'attachTo',
				'autoFocus',
				'closeOnOutsidePointerEvents',
				'offsetX',
				'scrollStrategy',
				'sideOffset',
				'state',
			],
			outputs: ['stateChanged', 'closed'],
		},
	],
	host: { 'data-slot': 'popover' },
})
export class HlmPopover {}
