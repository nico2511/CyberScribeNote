<script lang="ts">
  import { onMount } from "svelte";
  import {
    subscribeUserDialog,
    resolveUserDialogCancel,
    resolveUserDialogConfirm,
    resolveUserDialogPromptValue,
    type UserDialogRequest,
  } from "$lib/stores/userDialog";

  let request = $state<UserDialogRequest | null>(null);
  let promptValue = $state("");
  let dialogEl = $state<HTMLDivElement | null>(null);
  let inputEl = $state<HTMLInputElement | null>(null);

  $effect(() => {
    if (request?.kind === "prompt") {
      promptValue = request.defaultValue ?? "";
    }
  });

  $effect(() => {
    const current = request;
    const panel = dialogEl;
    if (!current || !panel) return;
    const isPrompt = current.kind === "prompt";
    queueMicrotask(() => {
      if (isPrompt && inputEl) {
        inputEl.focus();
        inputEl.select();
      } else {
        panel.focus();
      }
    });
  });

  function onKeydown(e: KeyboardEvent) {
    if (!request) return;
    if (e.key === "Escape") {
      e.preventDefault();
      resolveUserDialogCancel();
      return;
    }
    if (e.key === "Enter" && request.kind === "prompt" && e.target === inputEl) {
      e.preventDefault();
      resolveUserDialogPromptValue(promptValue);
    }
  }

  function submitPrompt() {
    resolveUserDialogPromptValue(promptValue);
  }

  onMount(() => subscribeUserDialog((next) => (request = next)));
</script>

{#if request}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    class="fixed inset-0 z-[100] flex items-center justify-center bg-black/30 backdrop-blur-sm p-4"
    role="presentation"
    onclick={resolveUserDialogCancel}
  >
    <div
      bind:this={dialogEl}
      class="w-full max-w-md rounded-3xl border border-border bg-surface p-5 shadow-lg"
      style:box-shadow="var(--shadow)"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-dialog-title"
      tabindex="-1"
      onclick={(e) => e.stopPropagation()}
      onkeydown={onKeydown}
    >
      <h2 id="user-dialog-title" class="text-sm font-semibold whitespace-pre-wrap">
        {request.message}
      </h2>

      {#if request.kind === "prompt"}
        <label class="mt-3 block">
          <span class="sr-only">Valeur</span>
          <input
            bind:this={inputEl}
            type="text"
            class="w-full rounded-xl border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-accent-blue"
            bind:value={promptValue}
          />
        </label>
      {/if}

      <div class="mt-4 flex justify-end gap-2">
        <button
          type="button"
          class="rounded-2xl border border-border px-3 py-1.5 text-xs hover:bg-surface-muted"
          onclick={resolveUserDialogCancel}
        >
          {request.cancelLabel ?? "Annuler"}
        </button>
        <button
          type="button"
          class="btn-accent px-3 py-1.5 text-xs"
          onclick={() => {
            if (!request) return;
            if (request.kind === "confirm") resolveUserDialogConfirm();
            else submitPrompt();
          }}
        >
          {request.confirmLabel ?? (request.kind === "confirm" ? "Confirmer" : "Valider")}
        </button>
      </div>
    </div>
  </div>
{/if}