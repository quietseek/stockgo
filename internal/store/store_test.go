package store

import (
	"path/filepath"
	"testing"

	"stockgo/internal/model"
)

func TestPortfolioServicePersistenceAndTransactions(t *testing.T) {
	tmpFile := filepath.Join(t.TempDir(), "state.json")
	svc, err := NewPortfolioService(tmpFile)
	if err != nil {
		t.Fatalf("NewPortfolioService failed: %v", err)
	}

	initial := svc.GetAppState()
	if len(initial.Watchlist) != 0 {
		t.Fatalf("expected empty starter watchlist, got %d", len(initial.Watchlist))
	}
	if len(initial.Transactions) != 0 {
		t.Fatalf("expected empty starter transactions, got %d", len(initial.Transactions))
	}

	// Add a transaction for a new symbol and verify it auto-adds to watchlist.
	st, err := svc.AddTransaction(model.Transaction{
		Symbol:     "usAAPL",
		Name:       "苹果",
		Market:     model.MarketUS,
		Type:       model.TxBuy,
		Shares:     10,
		Price:      220.5,
		Fee:        1.5,
		ExecutedAt: "2026-10-01T21:30",
		Note:       "测试建仓",
	})
	if err != nil {
		t.Fatalf("AddTransaction failed: %v", err)
	}
	if len(st.Transactions) != 1 {
		t.Fatalf("expected 1 transaction, got %d", len(st.Transactions))
	}
	if st.Transactions[0].Currency != model.CurrencyUSD {
		t.Fatalf("expected USD currency, got %s", st.Transactions[0].Currency)
	}

	foundWatch := false
	for _, w := range st.Watchlist {
		if w.Symbol == "usAAPL" {
			foundWatch = true
			break
		}
	}
	if !foundWatch {
		t.Fatalf("expected usAAPL to be auto-added to watchlist")
	}

	// Reload from disk to confirm atomic persistence.
	reloadedSvc, err := NewPortfolioService(tmpFile)
	if err != nil {
		t.Fatalf("reload failed: %v", err)
	}
	reloaded := reloadedSvc.GetAppState()
	if len(reloaded.Transactions) != 1 || reloaded.Transactions[0].Symbol != "usAAPL" {
		t.Fatalf("reloaded transactions mismatch: %+v", reloaded.Transactions)
	}

	// Export and re-import JSON backup.
	raw, err := reloadedSvc.ExportStateJSON()
	if err != nil {
		t.Fatalf("ExportStateJSON failed: %v", err)
	}
	if _, err := reloadedSvc.ClearTransactions(); err != nil {
		t.Fatalf("ClearTransactions failed: %v", err)
	}
	restored, err := reloadedSvc.ImportStateJSON(raw)
	if err != nil {
		t.Fatalf("ImportStateJSON failed: %v", err)
	}
	if len(restored.Transactions) != 1 {
		t.Fatalf("expected 1 restored transaction, got %d", len(restored.Transactions))
	}

	// Removing a watchlist item must also remove its associated transactions.
	afterRemove, err := reloadedSvc.RemoveWatchlistItem("usAAPL")
	if err != nil {
		t.Fatalf("RemoveWatchlistItem failed: %v", err)
	}
	if len(afterRemove.Transactions) != 0 {
		t.Fatalf("expected transactions to be removed with watchlist item, got %d", len(afterRemove.Transactions))
	}

	// Verify AI insight records with chronological blocks and symbol association persist across restarts.
	savedState, err := reloadedSvc.SaveInsight(model.InsightRecord{
		Title:     "深度诊断 · 贵州茅台",
		Scope:     "stock",
		Symbol:    "sh600519",
		Prompt:    "诊断贵州茅台",
		Response:  "多头趋势延续",
		AgentName: "Codex",
		Blocks: []model.InsightBlock{
			{ID: "b1", Kind: "tool", ToolCallID: "t1", Title: "mcp.stock-sdk.get_a_share_quotes", Status: "completed"},
			{ID: "b2", Kind: "text", Text: "多头趋势延续"},
		},
	})
	if err != nil {
		t.Fatalf("SaveInsight failed: %v", err)
	}
	if len(savedState.Insights) != 1 || len(savedState.Insights[0].Blocks) != 2 {
		t.Fatalf("expected 1 insight with 2 blocks, got %+v", savedState.Insights)
	}

	reloadedAgain, err := NewPortfolioService(tmpFile)
	if err != nil {
		t.Fatalf("second reload failed: %v", err)
	}
	gotInsights := reloadedAgain.GetAppState().Insights
	if len(gotInsights) != 1 || gotInsights[0].Symbol != "sh600519" || len(gotInsights[0].Blocks) != 2 {
		t.Fatalf("persisted insight mismatch: %+v", gotInsights)
	}

	// Verify DeleteInsightSession removes all turns belonging to a session without touching others.
	_, _ = reloadedAgain.SaveInsight(model.InsightRecord{SessionID: "sess-del", Title: "T1", Scope: "stock", Symbol: "sh600519", Prompt: "Q1", Response: "A1"})
	_, _ = reloadedAgain.SaveInsight(model.InsightRecord{SessionID: "sess-del", Title: "T2", Scope: "stock", Symbol: "sh600519", Prompt: "Q2", Response: "A2"})
	afterDel, err := reloadedAgain.DeleteInsightSession("sess-del")
	if err != nil {
		t.Fatalf("DeleteInsightSession failed: %v", err)
	}
	if len(afterDel.Insights) != 1 || afterDel.Insights[0].SessionID == "sess-del" {
		t.Fatalf("expected only original insight to remain, got %+v", afterDel.Insights)
	}
}
