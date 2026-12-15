<!--
Shared layout for the DEX market data pages: shows the data freeze notice above each page.
-->
<script lang="ts">
	import DexDataFreezeNotice from '$lib/explorer/DexDataFreezeNotice.svelte';

	let { children } = $props();
</script>

<DexDataFreezeNotice />

{@render children()}
