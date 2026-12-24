import {
  addEventListener,
  BUILD_ERROR,
  INIT_COMPLETE,
  INIT_ERROR,
  INIT_LOADING,
  INIT_START,
  LOGGER_ERROR,
  LOGGER_INFO,
  LOGGER_LOG,
  LOGGER_WARN,
} from "./events.ts";

/** Write each event to the console. A host calls this once. An import of `core` prints nothing. */
export function logToConsole(): void {
  addEventListener(INIT_START, (e) => { 
    console.time(INIT_COMPLETE); 
    console.log(INIT_START, e.detail);
  });
  addEventListener(INIT_COMPLETE, (e) => console.info(INIT_COMPLETE, e.detail));
  addEventListener(INIT_LOADING, (e) => console.log(INIT_LOADING, e.detail));
  addEventListener(INIT_ERROR, (e) => console.error(INIT_ERROR, e.detail));
  addEventListener(LOGGER_LOG, (e) => { 
    if (!e.detail) console.log(LOGGER_LOG, e.detail);
    console.log(e.detail);
  });
  addEventListener(LOGGER_ERROR, (e) => console.error(LOGGER_ERROR, e.detail));
  addEventListener(LOGGER_WARN, (e) => console.warn(LOGGER_WARN, e.detail));
  addEventListener(LOGGER_INFO, (e) => console.info(LOGGER_INFO, e.detail));
  addEventListener(BUILD_ERROR, (e) => console.error(BUILD_ERROR, e.detail));
}
