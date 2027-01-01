<!--
Vault detail page with performance, protocol, private-deposit, and third-party risk information.
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { discordUrl } from '$lib/config';
	import { capitalize } from '$lib/helpers/formatters';
	import VaultListingsSelector from '$lib/top-vaults/VaultListingsSelector.svelte';
	import Alert from '$lib/components/Alert.svelte';
	import Button from '$lib/components/Button.svelte';
	import Markdown from '$lib/components/Markdown.svelte';
	import MetricsBox from '$lib/components/MetricsBox.svelte';
	import Section from '$lib/components/Section.svelte';
	import TopVaultsOptIn from '$lib/top-vaults/TopVaultsOptIn.svelte';
	import SocialMediaTags from './SocialMetaTags.svelte';
	import VaultPageHeader from './VaultPageHeader.svelte';
	import VaultAccessAndUpdates from './VaultAccessAndUpdates.svelte';
	import VaultDescription from './VaultDescription.svelte';
	import ChartWithFeaturedMetrics from './ChartWithFeaturedMetrics.svelte';
	// Vault protocols do not report useful utilisation data.
	// import VaultUtilisationChart from '$lib/top-vaults/VaultUtilisationChart.svelte';
	import VaultMetrics from './VaultMetrics.svelte';
	import VaultTechnicalDetailsTable from './VaultTechnicalDetailsTable.svelte';
	import VaultPeriodicMetrics from './VaultPeriodicMetrics.svelte';
	import VaultCuratorInfo from './VaultCuratorInfo.svelte';
	import VaultProtocolInfo from './VaultProtocolInfo.svelte';
	import VaultRankings from './VaultRankings.svelte';
	import VaultTransactionStatus from './VaultTransactionStatus.svelte';
	import Core3Ratings from '$lib/top-vaults/Core3Ratings.svelte';
	import IconDiscord from '~icons/local/discord';
	import {
		getMorphoFlags,
		getVaultAssetType,
		getVaultProtocolDisplayName,
		isBlacklisted,
		isPermissionedVault,
		isUnknownVaultProtocol,
		isVaultDepositCapped,
		shouldShowVaultTvlDownMoreThan95PercentWarning
	} from '$lib/top-vaults/helpers';
	import { getCuratorSocialLogoUrl } from '$lib/social-card/helpers';
	import { getVaultProtocolLogoUrl } from '$lib/vault-protocol/helpers.js';

	let { data } = $props();
	let { vault, chain, protocolMetadata, curatorMetadata, stablecoinMetadata, generated_at, core3, categoryLinks } =
		$derived(data);
	let lagoonStatusFlags = $derived(
		new Set([
			...(vault.protocol_slug === 'lagoon-finance' || vault.protocol_slug === 'lagoon' ? vault.flags : []),
			...(vault.other_data?.vault_display_flags ?? [])
				.filter((flag) => flag.source === 'lagoon')
				.map((flag) => flag.type)
		])
	);
	let isPaused = $derived(lagoonStatusFlags.has('paused'));
	let depositsClosed = $derived(lagoonStatusFlags.has('deposits_closed'));
	let isUnlisted = $derived(lagoonStatusFlags.has('unlisted'));
	// The flags can be newer than the reasons in a replayed low-TVL record.
	let vaultWithTransactionStatus = $derived(
		isPaused || depositsClosed
			? {
					...vault,
					deposit_closed_reason: isPaused ? 'Paused' : 'Closed',
					deposit_next_open: null,
					redemption_closed_reason: isPaused ? 'Paused' : vault.redemption_closed_reason,
					redemption_next_open: isPaused ? null : vault.redemption_next_open
				}
			: vault
	);
	let morphoFlags = $derived(getMorphoFlags(vault));
	let notesDuplicateMorphoFlags = $derived(
		morphoFlags.red.length > 0 && vault.notes?.startsWith('Morpho has flagged this vault with the following issues:')
	);
	let blacklisted = $derived(isBlacklisted(vault));
	let showBlacklistedAlert = $derived(blacklisted && !notesDuplicateMorphoFlags);
	let showNotes = $derived(vault.notes != null && !notesDuplicateMorphoFlags);
	let isTokenisedFund = $derived(vault.flags.includes('tokenised_fund'));
	let assetType = $derived(getVaultAssetType(vault));
	let isPrivate = $derived(isPermissionedVault(vault));
	let isCapped = $derived(!depositsClosed && isVaultDepositCapped(vault));
	let showTvlWarning = $derived(shouldShowVaultTvlDownMoreThan95PercentWarning(vault));
	let showLongDurationWarning = $derived(vault.flags.includes('long_duration'));
	let showFortyAcresWithdrawalWarning = $derived(vault.flags.includes('forty_acres_withdrawal_risk'));
	let showWithdrawalCapacityWarning = $derived(vault.withdrawal_capacity_limit?.capacity_warning === true);
	let hasUnknownProtocol = $derived(isUnknownVaultProtocol(vault));
	let depositMayBeDisabled = $derived(!depositsClosed && vault.deposit_closed_reason != null);
	let redemptionMayBeDisabled = $derived(vault.redemption_closed_reason != null);
	let operationWarning = $derived(
		isCapped
			? redemptionMayBeDisabled
				? `Deposits are capped and withdrawals may be disabled for this ${assetType}`
				: `Deposits are capped for this ${assetType}`
			: depositMayBeDisabled && redemptionMayBeDisabled
				? `Deposits and withdrawals may be disabled for this ${assetType}`
				: depositMayBeDisabled
					? `Deposits may be disabled for this ${assetType}`
					: redemptionMayBeDisabled
						? `Withdrawals may be disabled for this ${assetType}`
						: undefined
	);
	let hasNotifications = $derived(
		isPaused ||
			depositsClosed ||
			isUnlisted ||
			operationWarning != null ||
			isPrivate ||
			morphoFlags.red.length > 0 ||
			morphoFlags.yellow.length > 0 ||
			showTvlWarning ||
			showLongDurationWarning ||
			showFortyAcresWithdrawalWarning ||
			showWithdrawalCapacityWarning ||
			showBlacklistedAlert ||
			hasUnknownProtocol
	);
	let chartLogoUrl = $derived(
		getCuratorSocialLogoUrl(curatorMetadata) ??
			(protocolMetadata ? getVaultProtocolLogoUrl(protocolMetadata.slug) : undefined)
	);
	let vaultInformationCardCount = $derived(
		[vault.description, curatorMetadata, protocolMetadata].filter((item) => item != null).length
	);
</script>

<SocialMediaTags {vault} {chain} {protocolMetadata} {curatorMetadata} {stablecoinMetadata} />

<main class="vault-details ds-3">
	<Section tag="header" padding="xs">
		<VaultListingsSelector />
	</Section>

	<VaultPageHeader {vault} />

	<Section class="vault-content" padding="md" --section-gap="var(--gap)">
		{#if hasNotifications}
			<div class="notification-stack">
				{#if isPaused}
					<Alert size="md" status="error" title={`${capitalize(assetType)} paused`}>
						Deposits, withdrawals and share transfers are paused.
					</Alert>
				{/if}

				{#if depositsClosed}
					<Alert size="md" status="warning" title="Deposits closed">
						This {assetType} is closing or has closed and no longer accepts new deposits.
					</Alert>
				{/if}

				{#if isUnlisted}
					<Alert size="md" status="warning" title={`Unlisted ${assetType}`}>
						Lagoon’s public app has no listing for this {assetType}.
					</Alert>
				{/if}

				{#if isTokenisedFund && (operationWarning || isPrivate || isPaused || depositsClosed)}
					<Alert size="md" status="info">
						{vault.name} is a tokenised fund. It is smart contract-based, but may not offer all features of vaults.
						<a href={resolve('/glossary/tokenised-fund')}
							>Read more about the differences between vaults and tokenised funds here.</a
						>
					</Alert>
				{:else if operationWarning && !isPaused}
					<Alert size="md" status="warning">{operationWarning}</Alert>
				{/if}

				{#if showWithdrawalCapacityWarning}
					<Alert size="md" status="warning">
						Immediate withdrawals from this {assetType} may be limited by available liquidity.
					</Alert>
				{/if}

				{#if isPrivate && !isTokenisedFund}
					<Alert size="md" status="warning"
						>This is a permissioned {assetType} and is not accepting deposits from outsiders</Alert
					>
				{/if}

				{#if showTvlWarning}
					<Alert size="md" status="warning">
						The value in this {assetType} is down more than 95% of its peak. The {assetType} is likely abandoned or facing
						issues.
					</Alert>
				{/if}

				{#if showLongDurationWarning}
					<Alert size="md" status="error">
						This {assetType} may have especially long duration redemption periods. Make sure you check the redemptions before
						depositing.
					</Alert>
				{/if}

				{#if showFortyAcresWithdrawalWarning}
					<Alert size="md" status="warning" title="40acres withdrawal risk">
						USDC lent to borrowers is unavailable for withdrawal until repaid, with no fixed repayment date.
						<a href="https://docs.40acres.finance/risk-disclosure" target="_blank" rel="noreferrer"
							>Read 40acres’ risk disclosure.</a
						>
					</Alert>
				{/if}

				{#if morphoFlags.red.length > 0}
					<Alert size="md" status="error" title={`Morpho red flags for this ${assetType}`}>
						{morphoFlags.red.map((flag) => capitalize(flag.replaceAll('_', ' '))).join(', ')}
					</Alert>
				{/if}

				{#if morphoFlags.yellow.length > 0}
					<Alert size="md" status="warning" title={`Morpho yellow flags for this ${assetType}`}>
						{morphoFlags.yellow.map((flag) => capitalize(flag.replaceAll('_', ' '))).join(', ')}
					</Alert>
				{/if}

				{#if showBlacklistedAlert}
					<Alert size="md" title="Blacklisted">
						{#if vault.notes}
							<div class="blacklisted-note">
								<Markdown content={vault.notes} />
							</div>
						{:else}
							Unknown reason
						{/if}
					</Alert>
				{/if}

				{#if hasUnknownProtocol}
					<Alert size="md" status="warning" title="Protocol not identified">
						<div>
							The underlying protocol has not been identified in the vault dataset yet. Contact us on Discord if you can
							help identify it.
						</div>
						<Button slot="cta" size="sm" label="Join Discord" href={discordUrl} target="_blank" rel="noreferrer">
							<IconDiscord slot="icon" />
						</Button>
					</Alert>
				{/if}
			</div>
		{/if}

		<VaultRankings {vault} {chain} {protocolMetadata} categories={categoryLinks} />

		<ChartWithFeaturedMetrics {vault} {chartLogoUrl} />

		<!-- Vault protocols do not report useful utilisation data.
		<VaultUtilisationChart {vault} />
		-->

		<VaultMetrics {vault} {stablecoinMetadata} {core3} />

		<div class="vault-information" class:single-card={vaultInformationCardCount === 1}>
			{#if vault.description}
				<MetricsBox class="description" title={`About the ${assetType}`}>
					{#key vault.id}
						<VaultDescription content={vault.description} />
					{/key}
				</MetricsBox>
			{/if}

			{#if curatorMetadata}
				<VaultCuratorInfo {vault} curator={curatorMetadata} />
			{/if}

			{#if protocolMetadata}
				<VaultProtocolInfo {vault} {protocolMetadata} />
			{/if}
		</div>

		{#if core3}
			<Core3Ratings
				{core3}
				protocolName={getVaultProtocolDisplayName(vault)}
				protocolSlug={vault.protocol_slug}
				context="vault"
			/>
		{/if}

		<VaultTransactionStatus vault={vaultWithTransactionStatus} />

		{#if showNotes && vault.notes}
			<MetricsBox class="notes" title="Notes">
				<Markdown content={vault.notes} />
			</MetricsBox>
		{/if}

		<VaultPeriodicMetrics {vault} {chain} />

		<VaultAccessAndUpdates {vault} />

		<VaultTechnicalDetailsTable vault={vaultWithTransactionStatus} {chain} {stablecoinMetadata} {generated_at} />
	</Section>

	<Section>
		<TopVaultsOptIn />
	</Section>
</main>

<style>
	.vault-details {
		:global(.vault-content) {
			grid-template-columns: minmax(0, 1fr);
			padding-block-start: var(--gap);
		}

		:global(:is(.desktop, .mobile)) {
			display: contents;
		}

		@media (--viewport-sm-down) {
			--padding: 1.25rem;
			--gap: 1.5rem;

			:global(.desktop) {
				display: none;
			}
		}

		@media (--viewport-md-up) {
			--padding: 1.75rem;
			--gap: 2rem;

			:global(.mobile) {
				display: none;
			}
		}
	}

	.notification-stack {
		display: grid;
		gap: var(--space-md);
	}

	/* Use the alert's text style. On wide screens, a first paragraph follows the title on the same line. */
	.blacklisted-note {
		&,
		:global(.markdown),
		:global(.markdown > p:first-child) {
			display: inline;
		}

		:global(.markdown :is(p, li)) {
			font: inherit;
			letter-spacing: inherit;
		}

		:global(.markdown > p:first-child + *) {
			margin-top: 1em;
		}

		:global(.markdown > :last-child) {
			margin-bottom: 0;
		}
	}

	.vault-information {
		display: grid;
		gap: var(--gap);

		@media (--viewport-lg-up) {
			grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr));
		}
	}

	:global(.vault-information.single-card :is(.curator-info, .protocol-info)) {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
	}

	:global(.vault-information.single-card .view-all-btn) {
		--button-width: auto;
		margin-top: 0;
	}

	:global(:is(.description, .notes)) {
		color: var(--c-text-extra-light);
		overflow-wrap: anywhere;

		:global(.markdown :is(h1, h2, h3, h4, h5, h6)) {
			font: var(--f-heading-xs-medium);
			font-size: 1rem;
			letter-spacing: 0.06em;
			text-transform: uppercase;
			color: var(--c-text-extra-light);
			margin-block: 1.5rem 1rem;

			@media (--viewport-sm-down) {
				font-size: 0.875rem;
			}
		}
	}
</style>
