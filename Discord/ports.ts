export type Payload = string | Record<string, unknown>;

export interface Sendable {
    send(payload: Payload): Promise<unknown>;
}

export interface AvatarOptions {
    readonly dynamic?: boolean;
    readonly extension?: 'png';
    readonly forceStatic?: boolean;
    readonly size?: number;
}

export interface MemberPort extends Sendable {
    readonly id: string;
    readonly displayName?: string;
    readonly roles: {
        readonly cache: { keys(): IterableIterator<string>; values(): IterableIterator<{ readonly name?: string }> };
        remove(roleIds: readonly string[]): Promise<unknown>;
    };
    displayAvatarURL?(options: AvatarOptions): string;
}

export interface InteractionMember {
    readonly roles: readonly string[] | { readonly cache: { keys(): IterableIterator<string> } };
}

export interface ChannelPort extends Sendable {
    send(payload: Payload): Promise<{ readonly id: string }>;
    readonly messages: {
        fetch(options: { readonly message: string; readonly force: boolean }): Promise<unknown>;
        edit(messageId: string, payload: Payload): Promise<unknown>;
    };
}

export interface GuildPort {
    readonly channels: {
        readonly cache: { get(id: string): ChannelPort | undefined };
        fetch(id: string): Promise<ChannelPort | null>;
    };
    readonly members: {
        readonly cache?: { get(id: string): MemberPort | undefined };
        fetch(id: string): Promise<MemberPort>;
    };
}

export interface UserPort {
    readonly id: string;
    readonly tag: string;
    readonly username: string;
}

export interface AvatarUser extends UserPort {
    displayAvatarURL(options: AvatarOptions): string;
}

export interface DirectUser extends UserPort, Sendable {}

export interface Asker {
    readonly id: string;
    readonly user: UserPort;
    readonly guild: GuildPort;
    readonly member?: InteractionMember | null;
}

export interface PageClick {
    readonly customId: string;
    readonly user: UserPort;
    deferUpdate(): Promise<unknown>;
    editReply(payload: Payload): Promise<unknown>;
}

export interface Collector {
    on(event: 'collect', listener: (click: PageClick) => Promise<void>): unknown;
    on(event: 'end', listener: () => void): unknown;
}

export interface SentReply {
    readonly createdTimestamp: number;
    createMessageComponentCollector(options: {
        readonly time: number;
        readonly filter: (click: PageClick) => boolean;
    }): Collector;
    edit(payload: Payload): Promise<unknown>;
}

export interface CommandOptions {
    getUser(name: string, required: true): AvatarUser;
    getUser(name: string): AvatarUser | null;
    getString(name: string, required: true): string;
    getString(name: string): string | null;
    getInteger(name: string): number | null;
    getSubcommand(): string;
}

interface Replyable {
    readonly replied: boolean;
    readonly deferred: boolean;
    reply(payload: Payload): Promise<unknown>;
}

export interface CommandInteraction extends Asker, Replyable {
    readonly commandName: string;
    readonly user: AvatarUser;
    readonly channelId: string;
    readonly createdTimestamp: number;
    readonly client: { readonly uptime: number; readonly user: { readonly id: string } };
    readonly options: CommandOptions;
    deferReply(): Promise<unknown>;
    deleteReply(): Promise<unknown>;
    editReply(payload: Payload): Promise<SentReply>;
    followUp(payload: Payload): Promise<unknown>;
}

export interface ComponentInteraction extends Asker, Replyable {
    readonly customId: string;
    readonly channelId: string;
    deferUpdate(): Promise<unknown>;
    editReply(payload: Payload): Promise<unknown>;
    followUp(payload: Payload): Promise<unknown>;
}

export interface TaskPickInteraction extends ComponentInteraction {
    readonly values: readonly string[];
}

export interface PeoplePickInteraction extends ComponentInteraction {
    readonly users: ReadonlyMap<string, DirectUser>;
}

export interface ApprovalMessage {
    readonly createdTimestamp: number;
    readonly embeds: readonly { readonly footer?: { readonly text?: string } | null }[];
    edit(payload: Payload): Promise<unknown>;
}

export interface ButtonInteraction extends ComponentInteraction {
    readonly message: ApprovalMessage;
}

export interface FocusedOption {
    readonly name: string;
    readonly value: string;
}

export interface AutocompleteInteraction {
    readonly commandName: string;
    readonly guild: GuildPort | null;
    readonly options: {
        getFocused(full: true): FocusedOption;
        getString(name: string): string | null;
        get(name: string): { readonly value?: unknown } | null;
    };
    respond(choices: readonly { readonly name: string; readonly value: string }[]): Promise<unknown>;
}
