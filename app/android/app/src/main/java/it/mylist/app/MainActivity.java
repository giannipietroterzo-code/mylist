package it.mylist.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AscoltoTelefono.class); // dettatura solo sul telefono (prova): va registrato prima di super
        super.onCreate(savedInstanceState);
    }
}
