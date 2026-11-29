<script lang="ts">
  import "../app.css";
  import { onMount } from "svelte";
  import { applyTheme, loadTheme } from "$lib/stores/theme";
  import ToastStack from "$lib/components/ToastStack.svelte";
  import UserDialogHost from "$lib/components/UserDialogHost.svelte";

  let { children } = $props();

  onMount(() => {
    applyTheme(loadTheme());
  });
</script>

{@render children()}
<ToastStack />
<UserDialogHost />
