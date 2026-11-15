package online.meetzo.app;

import android.os.Bundle;
import android.content.Context;
import android.content.res.Resources;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import java.util.Locale;
import java.util.concurrent.Executor;

/** Google Credential Manager bridge. It returns Google's token without creating a Firebase Auth session. */
@CapacitorPlugin(name = "GoogleCloudAuth")
public class GoogleCloudAuthPlugin extends Plugin {

    private static final String TAG = "GoogleCloudAuth";

    @PluginMethod
    public void signIn(PluginCall call) {
        // google-services generates this Web OAuth client resource from the
        // Android app's existing Firebase/Google project registration. It is
        // only the Google ID-token audience; Firebase Authentication is never
        // used to sign in or create a Meetzo session.
        Context context = getContext();
        Resources resources = context.getResources();
        int clientIdResource = resources.getIdentifier(
            "default_web_client_id",
            "string",
            context.getPackageName()
        );
        if (clientIdResource == 0) {
            Log.e(TAG, "Google Services did not provide the Web OAuth client resource");
            call.reject("Google sign-in is not configured for this build. Please install the latest app.", "google_sign_in_not_configured");
            return;
        }

        String serverClientId = context.getString(clientIdResource).trim();
        if (serverClientId.isEmpty() || !serverClientId.endsWith(".apps.googleusercontent.com")) {
            Log.e(TAG, "The generated Google Web OAuth client resource is invalid");
            call.reject("Google Cloud sign-in is not configured in this build.", "google_sign_in_not_configured");
            return;
        }

        GetSignInWithGoogleOption googleOption = new GetSignInWithGoogleOption.Builder(serverClientId).build();
        GetCredentialRequest request = new GetCredentialRequest.Builder()
            .addCredentialOption(googleOption)
            .build();

        CredentialManager manager = CredentialManager.create(getContext());
        Executor mainExecutor = ContextCompat.getMainExecutor(getContext());
        manager.getCredentialAsync(
            getActivity(),
            request,
            null,
            mainExecutor,
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    try {
                        Credential credential = response.getCredential();
                        if (!GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                            call.reject("Choose a Google account to continue.", "google_sign_in_no_google_account");
                            return;
                        }
                        Bundle credentialData = credential.getData();
                        GoogleIdTokenCredential googleCredential = GoogleIdTokenCredential.createFrom(credentialData);
                        String idToken = googleCredential.getIdToken();
                        if (idToken == null || idToken.trim().isEmpty()) {
                            call.reject("Google did not return an ID token. Please try again.", "google_sign_in_empty_token");
                            return;
                        }
                        JSObject result = new JSObject();
                        result.put("idToken", idToken);
                        call.resolve(result);
                    } catch (Exception exception) {
                        Log.e(TAG, "Google Credential Manager returned an invalid credential (" + exception.getClass().getSimpleName() + ")");
                        call.reject("Google could not complete sign-in. Please try again.", "google_sign_in_invalid_credential");
                    }
                }

                @Override
                public void onError(@NonNull GetCredentialException exception) {
                    if (exception instanceof GetCredentialCancellationException) {
                        call.reject("Google sign-in was cancelled.", "google_sign_in_cancelled");
                        return;
                    }
                    String errorType = exception.getClass().getSimpleName().toLowerCase(Locale.ROOT);
                    if (errorType.contains("nocredential")) {
                        call.reject("No Google account was returned. Add a Google account to this device and try again.", "google_sign_in_no_account");
                        return;
                    }
                    Log.e(TAG, "Google Credential Manager sign-in failed (" + exception.getClass().getSimpleName() + ")");
                    if (errorType.contains("providerconfiguration")) {
                        call.reject("Google sign-in is misconfigured for this app. Please install the latest version.", "google_sign_in_provider_configuration");
                        return;
                    }
                    call.reject("Google sign-in could not start. Check your connection and try again.", "google_sign_in_failed");
                }
            }
        );
    }

    @PluginMethod
    public void clearCredentialState(PluginCall call) {
        CredentialManager manager = CredentialManager.create(getContext());
        manager.clearCredentialStateAsync(
            new ClearCredentialStateRequest(),
            null,
            ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<Void, ClearCredentialException>() {
                @Override
                public void onResult(Void result) {
                    call.resolve();
                }

                @Override
                public void onError(@NonNull ClearCredentialException exception) {
                    // Local Meetzo sign-out must still complete if a provider cannot clear cached selection state.
                    call.resolve();
                }
            }
        );
    }
}
