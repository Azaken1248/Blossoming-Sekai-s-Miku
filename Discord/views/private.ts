export const EPHEMERAL = 64;

export const privately = <Body extends object>(body: Body): Body & { readonly flags: typeof EPHEMERAL } => ({
    ...body,
    flags: EPHEMERAL,
});
