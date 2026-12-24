# Scenario 21: esbuild lifecycle

A server gets requests before esbuild has started. esbuild accepts one `initialize()` for each process and rejects a second one with `Cannot call "initialize" more than once`. If each request started esbuild itself, only the first request would succeed.

`Esbuild` in `core/engine/esbuild/esbuild.ts` keeps the promise of the start in a private field. It sets the field before the first `await`, so each later caller finds the promise and waits for it. The host creates one `Esbuild` and passes it to every build.

| Situation | Result |
|---|---|
| Builds arrive before esbuild is ready | One start. All builds succeed. |
| A build comes after a stop | esbuild starts again. |
| A stop comes during a start | The stop waits for the start, because esbuild cannot stop a service that is still starting. |
| Two callers stop, and a third starts again between them | The new service keeps running. |
| A start fails | The next build tries again. |
| A second `Esbuild` starts while the first one runs | It fails, because the process has one esbuild service. |

Tests: `core/tests/21-esbuild-lifecycle.test.ts`
