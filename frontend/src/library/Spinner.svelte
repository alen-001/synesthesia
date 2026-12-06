<script lang="ts">
  let { size = 18 }: { size?: number } = $props()
</script>

<span class="spinner" style="width:{size}px;height:{size}px"></span>

<style>
  .spinner {
    display: inline-block;
    flex-shrink: 0;
    border-radius: 50%;
    border: 3px solid var(--border);
    border-top-color: var(--pink);
    border-right-color: var(--blue);
    animation: spin 0.7s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
