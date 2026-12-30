// Lo que contesta el depurador de la 3.0.0: el adaptador de la extensión, con un programa que recibe las órdenes de memoria.
import { CLRSDebugAdapter } from "../../test/reference/debug/CLRSDebugAdapter.js";
import { CLRSDebugSources } from "../../test/reference/debug/CLRSDebugSources.js";
import { linkProgram } from "../../src/language/linking/ProgramLinker.js";
import { MemorySourceResolver } from "../../src/language/linking/SourceResolver.js";
import { ExecutionTraceService } from "../../src/runtime/ExecutionTraceService.js";
import { attendStop, describeEvent, pathOf, pointsOf } from "./DebuggerConversation.mjs";
import { followReference } from "./ReferenceResults.mjs";

/**
 * @param {{ files: Record<string, string>, input?: string }} program
 * @param {string} code su JavaScript
 * @param {import("./FollowedPrograms.mjs").DebugSession} session
 * @param {{ directory: string, name: string }} options
 * @returns {Promise<any[]|null>} la conversación, o null si el programa no sirve de referencia
 */
export async function debugWithReference({ files, input = "" }, code, session, { directory, name }) {
    const resolver = new MemorySourceResolver(Object.fromEntries(
        Object.entries(files).map(([file, text]) => [pathOf(file).replaceAll("\\", "/"), text])));
    const traces = new ExecutionTraceService({ parallel: true });
    const conversation = [];
    // Los avisos llegan antes de que se apunte la respuesta que los provocó.
    const events = [];
    const record = (...items) => conversation.push(...items, ...events.splice(0));
    const answers = new Map();
    let configuration = null;
    let traceId = null;
    let failure = null;
    const nothing = () => {};
    const adapter = new CLRSDebugAdapter({
        messageEmitter: {
            event: nothing, dispose: nothing,
            fire: message => {
                if (message.type === "response") { answers.set(message.request_seq, message); } else { events.push(describeEvent(message)); }
            }
        },
        executionTraceService: traces,
        launchProgram: (received, owner) => {
            configuration = received;
            ({ traceId } = traces.start({ sourcePath: received.program, debug: true }, { owner }));

            return { controlSession: { ...Object.fromEntries(
                ["pause", "continue", "stepIn", "stepOver", "stepOut", "terminate", "setBreakpoints"].map(order => [order, nothing])) } };
        },
        createDebugSources: program => new CLRSDebugSources(program, { resolver, link: linkProgram }),
        logger: { error: (...details) => { failure = new Error(details.join(" ")); } }
    });
    let sequence = 0;
    const request = async (command, args = {}) => {
        adapter.handleMessage({ type: "request", seq: sequence += 1, command, arguments: args });
        if (failure != null) { throw failure; }

        const { success, message, body } = answers.get(sequence);

        return { success, message, body };
    };

    await request("launch", { program: pathOf(Object.keys(files)[0]), stopOnEntry: session.stopOnEntry });
    record();
    for (const points of pointsOf(files, session)) { record(await request("setBreakpoints", points)); }
    record(await request("configurationDone"));

    const result = await followReference(code, {
        directory, name, input,
        session: { breakpoints: configuration.__clrsBreakpoints, orders: session.orders, stopOnEntry: configuration.stopOnEntry }
    });

    if (result == null) { return null; }

    const orders = [...session.orders];

    for (const line of result.trace.split("\n").filter(text => text !== "")) {
        const event = JSON.parse(line);

        traces.accept(traceId, event);
        record();
        if (event.type === "stopped") { record(await attendStop(request, files, orders.shift())); }
    }
    adapter.dispose();

    return conversation;
}

