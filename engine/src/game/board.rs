pub(crate) const ALL: u128 = (1 << 121) - 1;
pub(crate) const LEFT: u128 = ALL / 2047;
pub(crate) const RIGHT: u128 = LEFT << 10;
pub(crate) const DIR: [(usize, u128); 4] = [
    (1, ALL ^ RIGHT),
    (11, ALL),
    (10, ALL ^ LEFT),
    (12, ALL ^ RIGHT),
];
pub(crate) type Board = [u128; 2];
pub(crate) fn bit(i: usize) -> u128 {
    1 << i
}
pub(crate) fn bits(mut a: u128) -> impl Iterator<Item = usize> {
    std::iter::from_fn(move || {
        if a == 0 {
            return None;
        }
        let i = a.trailing_zeros();
        a &= a - 1;
        Some(i as usize)
    })
}
pub(crate) fn empty(b: Board) -> u128 {
    ALL & !(b[0] | b[1])
}
