use stone235::{
    adjudication::{adjudicate, Adjudication},
    game::Position,
    search::{fast_move, solve},
};

#[test]
fn a_forced_win_can_reverse_the_current_lead() {
    let moves: Vec<u8> = include_str!("../../tests/fixtures/endgame.json")
        .trim()
        .trim_matches(&['[', ']'][..])
        .split(',')
        .map(|n| n.trim().parse().unwrap())
        .collect();
    let mut pos = Position::replay(&moves).unwrap();
    assert_eq!(pos.scores(), [13., 11.5]);
    assert_eq!(adjudicate(&pos, 0), Adjudication::Unknown);
    assert_eq!(adjudicate(&pos, 200000), Adjudication::FixedWinner(2));
    let mut passed = false;
    while !pos.over() {
        let i = fast_move(&pos).unwrap();
        pos.place(i).unwrap();
        if pos.passed() == 1 {
            passed = true;
            assert_eq!(pos.player(), 2);
            assert!(solve(&pos, 100000).unwrap().0 > 0);
        }
    }
    assert!(passed);
    assert!(pos.scores()[1] > pos.scores()[0]);
}
