pub fn main() {
    let target = std::env::var("TARGET").expect("Cargo must provide TARGET");
    assert_eq!(
        target, "x86_64-unknown-linux-gnu",
        "handy-desk-server server supports only x86_64-unknown-linux-gnu (Linux AMD64)"
    );
}
