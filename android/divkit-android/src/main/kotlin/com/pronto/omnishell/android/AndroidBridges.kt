package com.pronto.omnishell.android

import android.app.Activity
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.net.Uri
import android.print.PrintManager
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.browser.customtabs.CustomTabsIntent
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.pronto.omnishell.bridge.CheckoutReturnResult
import com.pronto.omnishell.bridge.CheckoutTabRequest
import com.pronto.omnishell.bridge.NativePrintHandler
import com.pronto.omnishell.bridge.PrintJobRequest
import com.pronto.omnishell.bridge.PrintJobResult
import com.pronto.omnishell.bridge.SecureSessionStore
import com.pronto.omnishell.storage.SqlDatabase
import com.pronto.omnishell.storage.SqlExecResult

class AndroidSqlDatabase(private val db: SQLiteDatabase) : SqlDatabase {
    override fun exec(sql: String, params: List<Any?>): SqlExecResult {
        val statements = splitStatements(sql)
        var totalChanges = 0L
        var lastInsertId = 0L
        db.beginTransaction()
        try {
            if (params.isNotEmpty() && statements.size == 1) {
                val stmtText = statements[0]
                val upper = stmtText.trimStart().uppercase()
                val stmt = db.compileStatement(stmtText)
                bindArgs(stmt, params)
                if (upper.startsWith("INSERT")) {
                    val inserted = stmt.executeInsert()
                    if (inserted >= 0L) {
                        lastInsertId = inserted
                    }
                    totalChanges = readChanges()
                } else if (upper.startsWith("UPDATE") || upper.startsWith("DELETE")) {
                    totalChanges = stmt.executeUpdateDelete().toLong()
                } else {
                    stmt.execute()
                    totalChanges = readChanges()
                }
            } else {
                for (st in statements) {
                    db.execSQL(st)
                    totalChanges += readChanges()
                    lastInsertId = readLastInsertRowId()
                }
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
        return SqlExecResult(rowsAffected = totalChanges, lastInsertRowId = lastInsertId)
    }

    private fun readChanges(): Long =
        db.compileStatement("SELECT changes()").simpleQueryForLong()

    private fun readLastInsertRowId(): Long =
        db.compileStatement("SELECT last_insert_rowid()").simpleQueryForLong()

    override fun query(sql: String, params: List<Any?>): List<Map<String, Any?>> {
        val bindArgs = params.map { it?.toString() }.toTypedArray()
        val rows = ArrayList<Map<String, Any?>>()
        db.rawQuery(sql, bindArgs).use { cursor ->
            val cols = cursor.columnNames
            while (cursor.moveToNext()) {
                val row = LinkedHashMap<String, Any?>(cols.size)
                for (i in cols.indices) {
                    row[cols[i]] = when (cursor.getType(i)) {
                        android.database.Cursor.FIELD_TYPE_NULL -> null
                        android.database.Cursor.FIELD_TYPE_INTEGER -> cursor.getLong(i)
                        android.database.Cursor.FIELD_TYPE_FLOAT -> cursor.getDouble(i)
                        android.database.Cursor.FIELD_TYPE_BLOB -> cursor.getBlob(i)
                        else -> cursor.getString(i)
                    }
                }
                rows.add(row)
            }
        }
        return rows
    }

    override fun close() {
        db.close()
    }

    private fun bindArgs(stmt: android.database.sqlite.SQLiteStatement, params: List<Any?>) {
        for ((idx, v) in params.withIndex()) {
            val pos = idx + 1
            when (v) {
                null -> stmt.bindNull(pos)
                is Int -> stmt.bindLong(pos, v.toLong())
                is Long -> stmt.bindLong(pos, v)
                is Float -> stmt.bindDouble(pos, v.toDouble())
                is Double -> stmt.bindDouble(pos, v)
                is Boolean -> stmt.bindLong(pos, if (v) 1L else 0L)
                is ByteArray -> stmt.bindBlob(pos, v)
                else -> stmt.bindString(pos, v.toString())
            }
        }
    }

    private fun splitStatements(sql: String): List<String> {
        val out = ArrayList<String>()
        val cur = StringBuilder()
        var inSingle = false
        for (ch in sql) {
            if (ch == '\'') inSingle = !inSingle
            if (ch == ';' && !inSingle) {
                val s = cur.toString().trim()
                if (s.isNotEmpty()) out.add(s)
                cur.clear()
            } else {
                cur.append(ch)
            }
        }
        val rem = cur.toString().trim()
        if (rem.isNotEmpty()) out.add(rem)
        return out
    }
}

class EncryptedPrefsSessionStore(context: Context) : SecureSessionStore {
    private val prefs = EncryptedSharedPreferences.create(
        context,
        "omnishell_auth_prefs",
        MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )

    override fun loadSessionJson(): String? = prefs.getString("session_json", null)

    override fun saveSessionJson(json: String) {
        prefs.edit().putString("session_json", json).apply()
    }

    override fun clearSession() {
        prefs.edit().remove("session_json").apply()
    }
}

class AndroidNativePrintHandler(private val activity: Activity) : NativePrintHandler {
    private var activePrintWebView: WebView? = null

    override fun printDocument(
        request: PrintJobRequest,
        onSuccess: (PrintJobResult) -> Unit,
        onFailure: (Throwable) -> Unit
    ) {
        activity.runOnUiThread {
            try {
                val webView = WebView(activity)
                activePrintWebView = webView
                webView.webViewClient = object : WebViewClient() {
                    private var submitted = false

                    override fun onPageFinished(view: WebView, url: String?) {
                        if (submitted) return
                        submitted = true
                        try {
                            val printManager = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
                            val adapter = view.createPrintDocumentAdapter(request.jobName)
                            val job = printManager.print(request.jobName, adapter, null)
                            onSuccess(
                                PrintJobResult(
                                    jobId = job.id.toString(),
                                    jobName = request.jobName,
                                    adapterType = "PrintManager",
                                    dpi = request.dpi,
                                    accepted = true
                                )
                            )
                        } catch (t: Throwable) {
                            onFailure(t)
                        }
                    }
                }
                webView.loadDataWithBaseURL(null, request.htmlContent ?: "", "text/html", "utf-8", null)
            } catch (t: Throwable) {
                onFailure(t)
            }
        }
    }

    override fun openCheckoutCustomTab(
        request: CheckoutTabRequest,
        onSuccess: (CheckoutReturnResult) -> Unit,
        onFailure: (Throwable) -> Unit
    ) {
        activity.runOnUiThread {
            try {
                CustomTabsIntent.Builder().build().launchUrl(activity, Uri.parse(request.checkoutUrl))
                onSuccess(
                    CheckoutReturnResult(
                        orderId = request.orderId,
                        outcome = "launched",
                        callbackUrl = request.returnUrl
                    )
                )
            } catch (t: Throwable) {
                onFailure(t)
            }
        }
    }
}
