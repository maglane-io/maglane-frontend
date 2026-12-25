import { Directive } from '@angular/core';

@Directive({
	selector: '[hlmSkeleton],hlm-skeleton',
	host: {
		'data-slot': 'skeleton',
		class: 'bg-muted rounded-md block motion-safe:animate-pulse',
	},
})
export class HlmSkeleton {}
