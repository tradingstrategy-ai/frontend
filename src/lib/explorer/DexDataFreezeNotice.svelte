<!--
@component
Warning shown above every DEX market data page under `/trading-view`: the data is only
updated until `DEX_DATA_FREEZE_DATE`. The wording reads correctly both before and after
that date, so it needs no change on the day itself.

@example

```svelte
	<DexDataFreezeNotice />
```
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { Alert, Button, Section } from '$lib/components';
	import { DEX_DATA_FREEZE_DATE, formatFreezeDate } from './data-freeze';

	const freezeDate = formatFreezeDate();
</script>

<Section padding="sm">
	<div data-testid="dex-data-freeze-notice">
		<Alert status="warning" size="md" title="DEX data is only updated until {freezeDate}">
			Exchange, trading pair, token and lending figures on these pages are not refreshed after
			<time datetime={DEX_DATA_FREEZE_DATE}>{freezeDate}</time>. Vault data is not affected.
			<Button slot="cta" size="sm" label="Explore vaults" href={resolve('/vaults')} />
		</Alert>
	</div>
</Section>
