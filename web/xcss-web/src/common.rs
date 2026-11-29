use serde_json::Value;
use wasm_bindgen::{JsCast, closure::Closure};
use xcss_web::api::{self, ApiError, RequestOptions};
use xcss_web::component::{component_props_builder, component_view};
pub use xcss_web::i18n::t;
use xcss_web::prelude::*;
pub fn enc(v: &str) -> String {
    js_sys::encode_uri_component(v)
        .as_string()
        .unwrap_or_default()
}
pub fn hash() -> String {
    web_sys::window()
        .unwrap()
        .location()
        .hash()
        .unwrap_or_default()
        .trim_start_matches('#')
        .into()
}
pub fn navigate(v: &str) {
    let _ = web_sys::window().unwrap().location().set_hash(v);
}
pub fn route() -> RwSignal<String> {
    let state = RwSignal::new(hash());
    let cb = Closure::<dyn FnMut(web_sys::Event)>::new(move |_| state.set(hash()));
    let cb = send_wrapper::SendWrapper::new(cb);
    let win = web_sys::window().unwrap();
    let _ = win.add_event_listener_with_callback("hashchange", cb.as_ref().unchecked_ref());
    on_cleanup(move || {
        let _ = web_sys::window()
            .unwrap()
            .remove_event_listener_with_callback("hashchange", cb.as_ref().unchecked_ref());
    });
    state
}
pub fn resource_typed<T: serde::de::DeserializeOwned + Clone + Send + Sync + 'static>(
    path: Signal<String>,
    revision: RwSignal<u64>,
    poll_ms: u32,
) -> (RwSignal<Option<T>>, RwSignal<Option<ApiError>>) {
    let data = RwSignal::new(None);
    let error = RwSignal::new(None);
    let previous = StoredValue::new(String::new());
    let visible = RwSignal::new(0u64);
    if poll_ms > 0 {
        let cb = Closure::<dyn FnMut(web_sys::Event)>::new(move |_| {
            if !web_sys::window().unwrap().document().unwrap().hidden() {
                visible.update(|v| *v += 1)
            }
        });
        let cb = send_wrapper::SendWrapper::new(cb);
        let doc = web_sys::window().unwrap().document().unwrap();
        let _ =
            doc.add_event_listener_with_callback("visibilitychange", cb.as_ref().unchecked_ref());
        on_cleanup(move || {
            let _ = web_sys::window()
                .unwrap()
                .document()
                .unwrap()
                .remove_event_listener_with_callback(
                    "visibilitychange",
                    cb.as_ref().unchecked_ref(),
                );
        });
    }
    Effect::new(move |_| {
        let path = path.get();
        revision.get();
        visible.get();
        let controller = web_sys::AbortController::new().unwrap();
        let stop = controller.signal();
        let cleanup_controller = send_wrapper::SendWrapper::new(controller);
        on_cleanup(move || cleanup_controller.abort());
        if path.is_empty() {
            data.set(None);
            return;
        }
        if previous.get_value() != path {
            data.set(None);
            previous.set_value(path.clone());
        }
        error.set(None);
        xcss_web::task::spawn_local(async move {
            let mut first = true;
            loop {
                if stop.aborted() {
                    break;
                }
                if first || poll_ms == 0 || !web_sys::window().unwrap().document().unwrap().hidden()
                {
                    first = false;
                    let result = api::request_typed_validated_with_options::<T>(
                        &path,
                        "GET",
                        None,
                        RequestOptions {
                            signal: Some(stop.clone()),
                            timeout_ms: 10_000,
                            max_response_bytes: 2 * 1024 * 1024,
                            ..Default::default()
                        },
                        |v| crate::contracts::validate(&path, v),
                    )
                    .await;
                    if stop.aborted() {
                        break;
                    }
                    match result {
                        Ok(v) => {
                            data.set(Some(v));
                            error.set(None)
                        }
                        Err(e) => error.set(Some(response_error(e))),
                    }
                }
                if poll_ms == 0 {
                    break;
                }
                gloo_timers::future::TimeoutFuture::new(poll_ms).await;
            }
        });
    });
    (data, error)
}
/// Serialize a DTO before starting a mutation; failures leave the request unsent.
pub fn mutation_json<T: serde::de::DeserializeOwned + 'static>(
    path: String,
    method: &'static str,
    body: impl serde::Serialize,
    busy: RwSignal<bool>,
    error: RwSignal<Option<ApiError>>,
    done: impl FnOnce(T) + 'static,
) {
    if busy.get_untracked() {
        return;
    }
    match api::encode_json_body(&body) {
        Ok(body) => mutation_typed(path, method, Some(body), busy, error, done),
        Err(e) => error.set(Some(e)),
    }
}
pub fn mutation(
    path: String,
    method: &'static str,
    body: Option<Value>,
    busy: RwSignal<bool>,
    error: RwSignal<Option<ApiError>>,
    done: impl FnOnce(Value) + 'static,
) {
    mutation_typed(path, method, body, busy, error, done)
}
pub fn mutation_typed<T: serde::de::DeserializeOwned + 'static>(
    path: String,
    method: &'static str,
    body: Option<Value>,
    busy: RwSignal<bool>,
    error: RwSignal<Option<ApiError>>,
    done: impl FnOnce(T) + 'static,
) {
    if busy.get_untracked() {
        return;
    }
    busy.set(true);
    error.set(None);
    let controller = web_sys::AbortController::new().unwrap();
    let stop = controller.signal();
    let cleanup_controller = send_wrapper::SendWrapper::new(controller);
    on_cleanup(move || cleanup_controller.abort());
    xcss_web::task::spawn_local(async move {
        let result = api::request_typed_validated_with_options::<T>(
            &path,
            method,
            body,
            RequestOptions {
                signal: Some(stop.clone()),
                ..Default::default()
            },
            |v| valid_mutation_response(&path, method, v),
        )
        .await;
        if stop.aborted() {
            return;
        }
        match result {
            Ok(v) => done(v),
            Err(e) => error.set(Some(response_error(e))),
        }
        busy.set(false);
    });
}
pub fn valid_name(v: &str) -> bool {
    let n = v.trim();
    !n.is_empty() && n.chars().count() <= 32 && !n.chars().any(char::is_control)
}
pub fn timestamp(v: &str) -> String {
    if v == "—" || v.is_empty() {
        return t("尚未配对", "Not paired yet");
    }
    let date = js_sys::Date::new(&wasm_bindgen::JsValue::from_str(v));
    if date.get_time().is_nan() {
        return t("未知", "Unknown");
    }
    let opts = js_sys::Object::new();
    let _ = js_sys::Reflect::set(&opts, &"timeZone".into(), &"UTC".into());
    let _ = js_sys::Reflect::set(&opts, &"hourCycle".into(), &"h23".into());
    format!(
        "{} UTC",
        date.to_locale_string(&xcss_web::i18n::locale(), &opts)
            .as_string()
            .unwrap_or_default()
    )
}
fn failure_message(error: &ApiError, fallback: &str) -> String {
    match error.status {
        400 | 409
            if !error.message.trim().is_empty()
                && error.message.chars().count() <= 512
                && !error.message.chars().any(char::is_control) =>
        {
            format!("{fallback} {}", error.message.trim())
        }
        401 => t(
            "登录已过期，请重新登录。",
            "Your session expired. Sign in again.",
        ),
        403 => t(
            "当前账号无权执行此操作。",
            "This account cannot perform this operation.",
        ),
        404 => t(
            "实例或记录已不存在，请刷新列表。",
            "This instance or record no longer exists. Refresh the list.",
        ),
        409 => t(
            "数据已变化，请重新读取后再保存。",
            "The data changed. Reload it before saving.",
        ),
        429 => match error.retry_after_seconds {
            Some(seconds) => t(
                &format!("请求过于频繁，请在 {seconds} 秒后重试。"),
                &format!("Too many requests. Retry in {seconds} seconds."),
            ),
            None => t(
                "请求过于频繁，请稍后重试。",
                "Too many requests. Try again shortly.",
            ),
        },
        0 if error.code == "request_timeout" => t(
            "请求超时，结果尚未确认。请先刷新核对，再决定是否重试。",
            "The request timed out and its outcome is unconfirmed. Refresh to check before retrying.",
        ),
        0 if error.code == "network_error" => t(
            "无法连接服务端，请检查连接并刷新核对。",
            "Cannot reach the server. Check the connection and refresh.",
        ),
        _ => fallback.to_owned(),
    }
}
#[component]
pub fn Failure(
    error: RwSignal<Option<ApiError>>,
    #[prop(default=t("操作未能完成，请刷新核对。","The operation did not complete. Refresh to check."))]
    message: String,
) -> impl IntoView {
    move || {
        error.get().map(|e| {
            View::new({
                #[allow(unreachable_code)]
                #[allow(unused_mut)]
                #[allow(clippy::let_and_return, clippy::let_unit_value, clippy::unit_arg)]
                component_view(
                    #[allow(clippy::needless_borrows_for_generic_args)]
                    &xcss_web::components::ErrorState,
                    {
                        let mut props = component_props_builder(&xcss_web::components::ErrorState)
                            .message(
                                #[allow(unused_braces)]
                                {
                                    failure_message(&e, &message)
                                },
                            )
                            .request_id(
                                #[allow(unused_braces)]
                                {
                                    e.request_id
                                },
                            )
                            .build();
                        props
                    },
                )
            })
        })
    }
}
#[component]
pub fn HeaderActions(
    create: Callback<()>,
    revision: RwSignal<u64>,
    busy: RwSignal<bool>,
) -> impl IntoView {
    View::new({
        #[allow(unreachable_code)]
        #[allow(unused_mut)]
        #[allow(clippy::let_and_return, clippy::let_unit_value, clippy::unit_arg)]
        component_view(
            #[allow(clippy::needless_borrows_for_generic_args)]
            &xcss_web::components::HeaderActions,
            {
                let mut props =
                    component_props_builder(&xcss_web::components::HeaderActions)
                        .children({
                            ::xcss_web::children::ToChildren::to_children(move || {
                                (
                        xcss_web::html::button()
                            .child(
                                #[allow(unused_braces)]
                                {
                                    xcss_web::svg::svg()
                                        .child(
                                            #[allow(unused_braces)]
                                            {
                                                xcss_web::svg::path().attr("d", "M12 5v14M5 12h14")
                                            },
                                        )
                                        .attr("width", "1em")
                                        .attr("height", "1em")
                                        .attr("viewBox", "0 0 24 24")
                                        .attr("aria-hidden", "true")
                                        .attr("fill", "none")
                                        .attr("stroke", "currentColor")
                                        .attr("stroke-width", "1.7")
                                },
                            )
                            .class("xcss-button")
                            .aria_label(
                                ::xcss_web::prelude::IntoAttributeValue::into_attribute_value(move ||
                                t("新建实例", "Create instance")),
                            )
                            .title(
                                ::xcss_web::prelude::IntoAttributeValue::into_attribute_value(move ||
                                t("新建实例", "Create instance")),
                            )
                            .disabled(
                                ::xcss_web::prelude::IntoAttributeValue::into_attribute_value(move ||
                                busy.get()),
                            )
                            .on(
                                xcss_web::ev::click,
                                move |_| create.run(()),
                            ),
                        xcss_web::html::button()
                            .child(
                                #[allow(unused_braces)]
                                {
                                    xcss_web::svg::svg()
                                        .child(
                                            #[allow(unused_braces)]
                                            {
                                                xcss_web::svg::path()
                                                    .attr("d", "M20 11a8 8 0 1 0-2 6M20 4v7h-7")
                                            },
                                        )
                                        .attr("width", "1em")
                                        .attr("height", "1em")
                                        .attr("viewBox", "0 0 24 24")
                                        .attr("aria-hidden", "true")
                                        .attr("fill", "none")
                                        .attr("stroke", "currentColor")
                                        .attr("stroke-width", "1.7")
                                },
                            )
                            .class("xcss-button")
                            .aria_label(
                                ::xcss_web::prelude::IntoAttributeValue::into_attribute_value(move ||
                                t("刷新", "Refresh")),
                            )
                            .title(
                                ::xcss_web::prelude::IntoAttributeValue::into_attribute_value(move ||
                                t("刷新", "Refresh")),
                            )
                            .disabled(
                                ::xcss_web::prelude::IntoAttributeValue::into_attribute_value(move ||
                                busy.get()),
                            )
                            .on(
                                xcss_web::ev::click,
                                move |_| revision.update(|v| *v += 1),
                            ),
                    )
                            })
                        })
                        .build();
                props
            },
        )
    })
}
fn response_error(error: ApiError) -> ApiError {
    if error.status == 0
        && matches!(
            error.code.as_str(),
            "invalid_typed_response_shape" | "invalid_response_contract"
        )
    {
        invalid_response()
    } else {
        error
    }
}
fn invalid_response() -> ApiError {
    ApiError {
        status: 502,
        code: "platform.invalid_response".into(),
        message: "Invalid response".into(),
        request_id: None,
        retryable: false,
        retry_after_seconds: None,
    }
}

fn valid_mutation_response(path: &str, method: &str, value: &Value) -> bool {
    let no_content = method == "DELETE"
        || method == "POST" && path.ends_with("/revoke")
        || method == "PATCH" && path.starts_with("/api/v1/monitoring/client-instances/");
    if no_content {
        value.is_null()
    } else {
        crate::contracts::validate(path, value)
    }
}

#[cfg(test)]
mod typed_response_tests {
    use super::*;
    #[test]
    fn conflict_feedback_keeps_the_public_recovery_instruction() {
        let mut error = ApiError::local("conflict");
        error.status = 409;
        error.message = "授权已被其他页面修改，请重新读取".into();
        let message = failure_message(&error, "Save failed.");
        assert!(message.contains("授权已被其他页面修改，请重新读取"));
        assert!(message.starts_with("Save failed."));
    }
    #[test]
    fn internal_error_feedback_does_not_show_remote_diagnostics() {
        let mut error = ApiError::local("internal_error");
        error.status = 500;
        error.message = "private transport diagnostic".into();
        assert_eq!(
            failure_message(&error, "Request failed."),
            "Request failed."
        );
    }
    #[test]
    fn transport_errors_are_not_reclassified_as_contract_errors() {
        let old_transport = ApiError::local("invalid_response_shape");
        assert_eq!(response_error(old_transport.clone()), old_transport);
        let abort = ApiError::local("request_aborted");
        assert_eq!(response_error(abort.clone()), abort);
        let mut unauthorized = ApiError::local("auth.session_required");
        unauthorized.status = 401;
        unauthorized.request_id = Some("request-1".into());
        assert_eq!(response_error(unauthorized.clone()), unauthorized);
        let invalid = response_error(ApiError::local("invalid_typed_response_shape"));
        assert_eq!(invalid.status, 502);
        assert_eq!(invalid.code, "platform.invalid_response");
        assert!(!invalid.retryable);
    }
}
