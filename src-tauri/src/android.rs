//! The two things Android needs Java for: its print service and opening a saved file.
use jni::{objects::{JObject, JValue}, JNIEnv};
use tauri::WebviewWindow;

/// Runs on the UI thread with the activity and the webview. Java exceptions are cleared and logged.
fn java(window: &WebviewWindow, run: impl FnOnce(&mut JNIEnv, &JObject, &JObject) -> jni::errors::Result<()> + Send + 'static) -> Result<(), String> {
    window
        .with_webview(move |webview| {
            webview.jni_handle().exec(move |env, activity, webview| {
                if let Err(e) = run(env, activity, webview) {
                    let _ = env.exception_describe();
                    let _ = env.exception_clear();
                    eprintln!("Android call failed: {e}");
                }
            })
        })
        .map_err(|e| e.to_string())
}

/// The system print dialog, which includes "Save as PDF".
pub fn print(window: &WebviewWindow) -> Result<(), String> {
    java(window, |env, activity, webview| {
        let service = env.new_string("print")?;
        let manager = env.call_method(activity, "getSystemService", "(Ljava/lang/String;)Ljava/lang/Object;", &[JValue::Object(&service)])?.l()?;
        let title = env.call_method(webview, "getTitle", "()Ljava/lang/String;", &[])?.l()?;
        let adapter = env.call_method(webview, "createPrintDocumentAdapter", "(Ljava/lang/String;)Landroid/print/PrintDocumentAdapter;", &[JValue::Object(&title)])?.l()?;
        env.call_method(
            &manager,
            "print",
            "(Ljava/lang/String;Landroid/print/PrintDocumentAdapter;Landroid/print/PrintAttributes;)Landroid/print/PrintJob;",
            &[JValue::Object(&title), JValue::Object(&adapter), JValue::Object(&JObject::null())],
        )?;
        Ok(())
    })
}

/// Hands a saved document to whichever app can show it.
pub fn view(window: &WebviewWindow, uri: String) -> Result<(), String> {
    java(window, move |env, activity, _| {
        let text = env.new_string(uri)?;
        let uri = env.call_static_method("android/net/Uri", "parse", "(Ljava/lang/String;)Landroid/net/Uri;", &[JValue::Object(&text)])?.l()?;
        let action = env.new_string("android.intent.action.VIEW")?;
        let intent = env.new_object("android/content/Intent", "(Ljava/lang/String;Landroid/net/Uri;)V", &[JValue::Object(&action), JValue::Object(&uri)])?;
        // FLAG_GRANT_READ_URI_PERMISSION
        env.call_method(&intent, "addFlags", "(I)Landroid/content/Intent;", &[JValue::Int(1)])?;
        env.call_method(activity, "startActivity", "(Landroid/content/Intent;)V", &[JValue::Object(&intent)])?;
        Ok(())
    })
}
