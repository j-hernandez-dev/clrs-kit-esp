import {
    readFile
} from "node:fs/promises";

import {
    ApplicationError
} from "../../errors/ApplicationError.js";
import { removeByteOrderMark } from "../../infrastructure/sources/ByteOrderMark.js";

export class NodeSourceFileReader {

    constructor(options = {}) {
        this.readFile =
            options.readFile ?? readFile;
    }

    async read(sourcePath) {
        try {
            return removeByteOrderMark(
                await this.readFile(
                    sourcePath,
                    "utf8"
                )
            );
        } catch (error) {
            if (error?.code === "ENOENT") {
                throw ApplicationError
                    .sourceNotFound(
                        sourcePath,
                        error
                    );
            }

            throw ApplicationError
                .sourceReadFailure(
                    sourcePath,
                    error
                );
        }
    }
}
