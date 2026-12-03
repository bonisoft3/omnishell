// The chart's guard over the intent column `sound` writes: the reference's
// params say which value fires the arrow.
({ context }, params) => context.items[0]?.want === params.want;
