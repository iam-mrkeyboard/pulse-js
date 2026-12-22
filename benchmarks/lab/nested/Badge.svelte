<script>let { text } = $props(); let n = $state(0);</script>
<b class="badge"><i>{text}</i><button onclick={() => n++}>{n}</button></b>
