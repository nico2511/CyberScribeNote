<script lang="ts">
  import SearchPanel from "$lib/components/SearchPanel.svelte";
  import SettingsPanel from "$lib/components/SettingsPanel.svelte";
  import VoiceOverlay from "$lib/components/VoiceOverlay.svelte";
  import AiCompanionPanel from "$lib/components/AiCompanionPanel.svelte";
  import ScribeBuddy from "$lib/components/ScribeBuddy.svelte";
  import ScribePalette from "$lib/components/ScribePalette.svelte";
  import WelcomeSplash from "$lib/components/WelcomeSplash.svelte";
  import SetupWizard from "$lib/components/SetupWizard.svelte";
  import NoteHistoryPanel from "$lib/components/NoteHistoryPanel.svelte";
  import type { ApplyDestination } from "$lib/ai/proposalDestinations";
  import type { AiCompanionIssue, AiCompanionRetryContext, AiSuggestion, OllamaStatus, VoiceStatus } from "$lib/types";
  import type { BuddyAction, BuddyMood } from "$lib/ai/scribeBuddy";
  import type { SkillId } from "$lib/ai/skills";
  import type { SkillRouteInput } from "$lib/ai/skillRouter";
  import type { BuddyTip } from "$lib/ai/scribeBuddy";

  interface SearchHit {
    path: string;
    title: string;
    snippet: string;
  }

  interface Props {
    searchOpen: boolean;
    searchQuery: string;
    searchResults: SearchHit[];
    searchLoading: boolean;
    onSearchQuery: (q: string) => void;
    onSearchSelect: (path: string) => void;
    onSearchClose: () => void;
    settingsOpen: boolean;
    vaultPath: string;
    onSettingsClose: () => void;
    onOllamaUpdated: (s: OllamaStatus) => void;
    onVaultChanged: (path: string) => void | Promise<void>;
    voiceStatus: VoiceStatus;
    companionOpen: boolean;
    noteSelected: boolean;
    noteContext: string;
    notePath: string | null;
    suggestions: AiSuggestion[];
    aiLoading: boolean;
    proactiveLoading: boolean;
    proactiveEnabled: boolean;
    autoTypoFixEnabled: boolean;
    autoSummarizeEnabled: boolean;
    buddyEnabled: boolean;
    proactiveStatus: string;
    customTargetLabel: string;
    skillRouteContext: Omit<SkillRouteInput, "text">;
    ollamaAvailable: boolean;
    dictationToPrompt: { text: string; id: number } | null;
    onVoiceToggle: () => void;
    onContextChange: (v: string) => void;
    onProactiveToggle: (v: boolean) => void;
    onAutoTypoToggle: (v: boolean) => void;
    onAutoSummarizeToggle: (v: boolean) => void;
    onBuddyToggle: (v: boolean) => void;
    onCustomPrompt: (instruction: string) => void;
    onSkill: (id: SkillId) => void;
    onSkillPlan: (ids: SkillId[]) => void;
    onApplySuggestion: (id: string, destination?: ApplyDestination) => void;
    onSuggestionAdjust?: (id: string, instruction: string) => void | Promise<void>;
    onDismissSuggestion: (id: string) => void;
    onDismissAllSuggestions: () => void;
    companionIssues: AiCompanionIssue[];
    onDismissCompanionIssue: (id: string) => void;
    onRetryCompanionIssue: (ctx: AiCompanionRetryContext) => void | Promise<void>;
    onOpenRagSource: (query: string) => void;
    onCompanionClose: () => void;
    onCustomPromptFocusChange: (focused: boolean) => void;
    onDictationToPromptConsumed: () => void;
    buddyVisible: boolean;
    buddyMood: BuddyMood;
    buddyTip: BuddyTip | null;
    buddyPanelOpen: boolean;
    onBuddyAction: (action: BuddyAction) => void;
    onOpenCompanion: () => void;
    onOpenScribePalette: () => void;
    onBuddyOpenPalette: () => void;
    onDismissBuddyTip: () => void;
    scribePaletteOpen: boolean;
    scribePaletteQuery: string;
    scribePaletteHasSelection: boolean;
    onScribePaletteQuery: (q: string) => void;
    onScribePaletteSkill: (id: SkillId) => void;
    onScribePaletteBrain: (instruction: string) => void;
    onScribePaletteFreePrompt: (instruction: string) => void;
    onScribePaletteClose: () => void;
    setupOpen: boolean;
    onSetupComplete: () => void;
    splashOpen: boolean;
    onSplashDismiss: (dontShowAgain: boolean) => void;
    historyOpen: boolean;
    noteContent: string;
    onHistoryClose: () => void;
    onHistoryRestored: (content: string) => void;
    focusMode?: boolean;
  }

  let {
    searchOpen,
    searchQuery,
    searchResults,
    searchLoading,
    onSearchQuery,
    onSearchSelect,
    onSearchClose,
    settingsOpen,
    vaultPath,
    onSettingsClose,
    onOllamaUpdated,
    onVaultChanged,
    voiceStatus,
    companionOpen,
    noteSelected,
    noteContext,
    notePath,
    suggestions,
    aiLoading,
    proactiveLoading,
    proactiveEnabled,
    autoTypoFixEnabled,
    autoSummarizeEnabled,
    buddyEnabled,
    proactiveStatus,
    customTargetLabel,
    skillRouteContext,
    ollamaAvailable,
    dictationToPrompt,
    onVoiceToggle,
    onContextChange,
    onProactiveToggle,
    onAutoTypoToggle,
    onAutoSummarizeToggle,
    onBuddyToggle,
    onCustomPrompt,
    onSkill,
    onSkillPlan,
    onApplySuggestion,
    onSuggestionAdjust,
    onDismissSuggestion,
    onDismissAllSuggestions,
    companionIssues,
    onDismissCompanionIssue,
    onRetryCompanionIssue,
    onOpenRagSource,
    onCompanionClose,
    onCustomPromptFocusChange,
    onDictationToPromptConsumed,
    buddyVisible,
    buddyMood,
    buddyTip,
    buddyPanelOpen,
    onBuddyAction,
    onOpenCompanion,
    onOpenScribePalette,
    onBuddyOpenPalette,
    onDismissBuddyTip,
    scribePaletteOpen,
    scribePaletteQuery,
    scribePaletteHasSelection,
    onScribePaletteQuery,
    onScribePaletteSkill,
    onScribePaletteBrain,
    onScribePaletteFreePrompt,
    onScribePaletteClose,
    setupOpen,
    onSetupComplete,
    splashOpen,
    onSplashDismiss,
    historyOpen,
    noteContent,
    onHistoryClose,
    onHistoryRestored,
    focusMode = false,
  }: Props = $props();
</script>

<SearchPanel
  open={searchOpen}
  query={searchQuery}
  results={searchResults}
  loading={searchLoading}
  onQueryChange={onSearchQuery}
  onSelect={onSearchSelect}
  onClose={onSearchClose}
/>

<SettingsPanel
  open={settingsOpen}
  {vaultPath}
  onClose={onSettingsClose}
  {onOllamaUpdated}
  {onVaultChanged}
  {buddyEnabled}
  {autoTypoFixEnabled}
  {proactiveEnabled}
  {autoSummarizeEnabled}
  {onBuddyToggle}
  {onAutoTypoToggle}
  {onAutoSummarizeToggle}
  {onProactiveToggle}
/>

<VoiceOverlay
  recording={voiceStatus.recording}
  transcribing={voiceStatus.transcribing}
  modelLoading={voiceStatus.modelLoading}
  hotkey={voiceStatus.hotkey}
/>

<AiCompanionPanel
  open={companionOpen && noteSelected && !focusMode}
  {voiceStatus}
  onToggleRecord={onVoiceToggle}
  {noteContext}
  {notePath}
  {suggestions}
  {aiLoading}
  {proactiveLoading}
  {proactiveStatus}
  {customTargetLabel}
  {onContextChange}
  {onCustomPrompt}
  {onSkill}
  {skillRouteContext}
  {onSkillPlan}
  {ollamaAvailable}
  onApply={onApplySuggestion}
  onAdjust={onSuggestionAdjust}
  onDismiss={onDismissSuggestion}
  onDismissAll={onDismissAllSuggestions}
  {companionIssues}
  onDismissIssue={onDismissCompanionIssue}
  onRetryIssue={onRetryCompanionIssue}
  {onOpenRagSource}
  onClose={onCompanionClose}
  {onCustomPromptFocusChange}
  {dictationToPrompt}
  {onDictationToPromptConsumed}
  onOpenScribePalette={onOpenScribePalette}
/>

<ScribePalette
  open={scribePaletteOpen}
  query={scribePaletteQuery}
  hasSelection={scribePaletteHasSelection}
  {ollamaAvailable}
  onQueryChange={onScribePaletteQuery}
  onSkill={onScribePaletteSkill}
  onBrain={onScribePaletteBrain}
  onFreePrompt={onScribePaletteFreePrompt}
  onClose={onScribePaletteClose}
/>

{#if notePath}
  <ScribeBuddy
    visible={buddyVisible && !focusMode}
    mood={buddyMood}
    tip={buddyTip}
    panelOpen={buddyPanelOpen}
    onAction={onBuddyAction}
    {onOpenCompanion}
    onOpenPalette={onBuddyOpenPalette}
    onDismissTip={onDismissBuddyTip}
  />
{/if}

<SetupWizard open={setupOpen} {onOllamaUpdated} onComplete={onSetupComplete} />

<WelcomeSplash open={splashOpen && !setupOpen} onDismiss={onSplashDismiss} />

{#if notePath}
  <NoteHistoryPanel
    open={historyOpen}
    {notePath}
    currentContent={noteContent}
    onClose={onHistoryClose}
    onRestored={onHistoryRestored}
  />
{/if}