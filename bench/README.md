# Benchmarks

Run these before and after a change that should make bundlejs faster. They do not run in CI, because times on shared machines change too much. CI checks exact values instead: the old URLs, the size of the Worker, and both engines.

```sh
deno task -f @bundle/bench build   # engines and package sources
deno task -f @bundle/bench api     # cost of the /v1 contract
```

The first `build` run downloads the packages into `.cache`. Later runs do not use the network.

- **Each bundle is loaded and used before it is timed.** A wrong result stops the benchmark.
- **Compare requests and bytes first.** They are the same on every machine. Compare times only from the same machine.
- **Files come from memory**, so the times leave out the network. A build with 600 requests is much slower in production than here.
