fn main() {
    println!("cargo:rerun-if-changed=scord.ico");
    winresource::WindowsResource::new()
        .set_icon("scord.ico")
        .compile()
        .unwrap();
}
