package it.mylist.app;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognitionSupport;
import android.speech.RecognitionSupportCallback;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.List;

/**
 * Dettatura che lavora solo sul telefono: il riconoscitore «on-device» di Android (Android 12 e successivi), che per
 * costruzione non manda l'audio in rete. Se il pacchetto della lingua non c'è, si ferma con un errore: non ripiega
 * mai sul riconoscitore online. Stessi eventi del plugin della community (partialResults, listeningState), così in
 * native.js basta scegliere quale dei due usare.
 */
@CapacitorPlugin(name = "AscoltoTelefono")
public class AscoltoTelefono extends Plugin {
    private SpeechRecognizer rec;
    private PluginCall attesa;

    private Intent intento(String lingua) {
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lingua);
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        i.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
        i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getActivity().getPackageName());
        return i;
    }

    private boolean puo() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
    }

    private static JSArray lista(List<String> l) {
        JSArray a = new JSArray();
        if (l != null) for (String s : l) a.put(s);
        return a;
    }

    /** { android, disponibile, installate[], inArrivo[], scaricabili[] } — le liste solo da Android 13 */
    @PluginMethod
    public void stato(PluginCall call) {
        String lingua = call.getString("language", "it-IT");
        JSObject r = new JSObject();
        r.put("android", Build.VERSION.RELEASE);
        r.put("sdk", Build.VERSION.SDK_INT);
        r.put("disponibile", puo());
        if (!puo() || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) { call.resolve(r); return; }
        getActivity().runOnUiThread(() -> {
            SpeechRecognizer s = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
            try {
                s.checkRecognitionSupport(intento(lingua), getContext().getMainExecutor(), new RecognitionSupportCallback() {
                    @Override public void onSupportResult(RecognitionSupport sup) {
                        r.put("installate", lista(sup.getInstalledOnDeviceLanguages()));
                        r.put("inArrivo", lista(sup.getPendingOnDeviceLanguages()));
                        r.put("scaricabili", lista(sup.getSupportedOnDeviceLanguages()));
                        s.destroy(); call.resolve(r);
                    }
                    @Override public void onError(int err) { r.put("errore", err); s.destroy(); call.resolve(r); }
                });
            } catch (Exception e) { r.put("errore", String.valueOf(e.getMessage())); s.destroy(); call.resolve(r); }
        });
    }

    /** chiede ad Android di scaricare il pacchetto della lingua (Android 13 e successivi) */
    @PluginMethod
    public void scarica(PluginCall call) {
        String lingua = call.getString("language", "it-IT");
        if (!puo() || Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) { call.reject("non disponibile"); return; }
        getActivity().runOnUiThread(() -> {
            SpeechRecognizer s = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
            try { s.triggerModelDownload(intento(lingua)); call.resolve(); }
            catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
            finally { s.destroy(); }
        });
    }

    @PluginMethod
    public void start(PluginCall call) {
        String lingua = call.getString("language", "it-IT");
        if (!puo()) { call.reject("lingua non disponibile sul telefono"); return; }
        call.setKeepAlive(true);
        getActivity().runOnUiThread(() -> {
            chiudi();
            attesa = call;
            rec = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
            rec.setRecognitionListener(new Ascoltatore());
            rec.startListening(intento(lingua));
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> { if (rec != null) rec.stopListening(); call.resolve(); });
    }

    private void chiudi() {
        if (rec != null) { try { rec.destroy(); } catch (Exception ignored) {} rec = null; }
    }

    private void segnala(String s) {
        JSObject o = new JSObject(); o.put("status", s); notifyListeners("listeningState", o);
    }

    private void fine(ArrayList<String> parole, String errore) {
        PluginCall c = attesa; attesa = null;
        segnala("stopped");
        chiudi();
        if (c == null) return;
        c.setKeepAlive(false);
        if (errore != null) { c.reject(errore); return; }
        JSObject r = new JSObject(); r.put("matches", lista(parole)); c.resolve(r);
    }

    private class Ascoltatore implements RecognitionListener {
        @Override public void onReadyForSpeech(Bundle b) { segnala("started"); }
        @Override public void onBeginningOfSpeech() {}
        @Override public void onRmsChanged(float v) {}
        @Override public void onBufferReceived(byte[] b) {}
        @Override public void onEndOfSpeech() {}
        @Override public void onEvent(int t, Bundle b) {}
        @Override public void onPartialResults(Bundle b) {
            ArrayList<String> m = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (m == null || m.isEmpty()) return;
            JSObject o = new JSObject(); o.put("matches", lista(m)); notifyListeners("partialResults", o);
        }
        @Override public void onResults(Bundle b) { fine(b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION), null); }
        @Override public void onError(int e) {
            String m;
            switch (e) {
                case SpeechRecognizer.ERROR_NO_MATCH: m = "no match"; break;
                case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: m = "speech timeout"; break;
                case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: m = "busy"; break;
                case SpeechRecognizer.ERROR_CLIENT: m = "client"; break;
                case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: m = "permission"; break;
                case SpeechRecognizer.ERROR_AUDIO: m = "audio"; break;
                case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
                case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE: m = "lingua non disponibile sul telefono"; break;
                default: m = "errore " + e;
            }
            fine(null, m);
        }
    }
}
